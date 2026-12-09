"""OpenRouter chat-completions client with automatic fallback across free models."""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.ai import catalog
from app.ai.jsonutil import extract_json
from app.core.config import settings

RETRYABLE = {402, 404, 408, 409, 425, 429, 500, 502, 503, 504}


class AIUnavailable(RuntimeError):
    """No model could answer (no API key, rate limits on every model, network down...)."""

    def __init__(self, message: str, attempts: Optional[List[Dict[str, Any]]] = None):
        super().__init__(message)
        self.attempts = attempts or []


@dataclass
class AIResult:
    text: str
    model: str
    latency_ms: float
    usage: Dict[str, Any] = field(default_factory=dict)
    attempts: List[Dict[str, Any]] = field(default_factory=list)


def _content_to_text(message: Dict[str, Any]) -> str:
    content = message.get("content")
    if isinstance(content, list):  # some providers return content parts
        content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
    # Never fall back to `reasoning`: a reasoning model that leaves `content` empty ran out of tokens
    # while planning, and its notes ("Applying citation constraints...") are not an answer.
    return (content or "").strip()


def _failure_message(attempts: List[Dict[str, Any]]) -> str:
    """One short, readable sentence; the per-model details stay in `attempts`."""
    errors = " ".join(str(a.get("error", "")) for a in attempts).lower()
    if "per-day" in errors or "per day" in errors:
        return ("The daily free AI quota on OpenRouter is used up (about 50 requests/day on a free account; "
                "adding $10 of credits raises it to 1000/day). It resets daily. Showing a rule-based answer.")
    if attempts and all(a.get("status") == 429 for a in attempts):
        return "All free AI models are busy right now (rate-limited). Showing a rule-based answer; try again in a minute."
    if attempts and all("deadline" in str(a.get("error", "")) or "network" in str(a.get("error", "")) for a in attempts):
        return "The AI models did not respond in time. Showing a rule-based answer."
    return f"No AI model could answer ({len(attempts)} tried). Showing a rule-based answer."


MIN_COMPLETION_TOKENS = 3000


class OpenRouterClient:
    @property
    def configured(self) -> bool:
        return bool(settings.OPENROUTER_API_KEY.strip())

    def _headers(self) -> Dict[str, str]:
        headers = {
            "Authorization": f"Bearer {settings.OPENROUTER_API_KEY.strip()}",
            "Content-Type": "application/json",
            "X-Title": "VisionQuest",
        }
        if settings.APP_URL:
            headers["HTTP-Referer"] = settings.APP_URL
        return headers

    async def complete(
        self,
        messages: List[Dict[str, Any]],
        *,
        vision: bool = False,
        model: Optional[str] = None,
        json_mode: bool = False,
        max_tokens: int = 900,
        temperature: float = 0.4,
        deadline: Optional[float] = None,
        required_keys: Tuple[str, ...] = (),
    ) -> AIResult:
        """Try each model in the chain. With json_mode, a reply that is not a JSON object (or lacks
        required_keys) counts as a failure and the next model is tried; if no model returns valid JSON,
        the first non-empty reply is returned as a best effort."""
        if not self.configured:
            raise AIUnavailable("No AI key is configured (OPENROUTER_API_KEY is not set), so this is a rule-based answer.")

        models = await catalog.chain(vision=vision, preferred=model)
        json_capable = {m.id for m in catalog.cached_models() if m.json_mode}
        attempts: List[Dict[str, Any]] = []
        best_effort: Optional[AIResult] = None
        started_all = time.perf_counter()

        async with httpx.AsyncClient(timeout=httpx.Timeout(settings.AI_TIMEOUT_SECONDS, connect=10)) as client:
            for model_id in models:
                if deadline and time.monotonic() > deadline:
                    attempts.append({"model": model_id, "error": "skipped: request deadline reached"})
                    break
                payload: Dict[str, Any] = {
                    "model": model_id,
                    "messages": messages,
                    # Reasoning models count their hidden thinking against max_tokens; with a tight cap they
                    # think until it runs out and return nothing. It is only a ceiling, so short answers stay short.
                    "max_tokens": max(max_tokens, MIN_COMPLETION_TOKENS),
                    "temperature": temperature,
                }
                if json_mode and model_id in json_capable:
                    payload["response_format"] = {"type": "json_object"}
                started = time.perf_counter()
                try:
                    response = await client.post(
                        f"{settings.OPENROUTER_BASE_URL}/chat/completions", headers=self._headers(), json=payload
                    )
                except httpx.HTTPError as exc:
                    attempts.append({"model": model_id, "error": f"network: {exc.__class__.__name__}"})
                    continue

                ms = round((time.perf_counter() - started) * 1000, 1)
                if response.status_code == 401:
                    raise AIUnavailable("OpenRouter rejected the API key (401). Check OPENROUTER_API_KEY.", attempts)
                if response.status_code in RETRYABLE or response.status_code >= 500:
                    attempts.append({"model": model_id, "status": response.status_code, "ms": ms, "error": _error_text(response)})
                    continue
                if response.status_code >= 400:
                    attempts.append({"model": model_id, "status": response.status_code, "ms": ms, "error": _error_text(response)})
                    continue

                data = response.json()
                if data.get("error"):
                    attempts.append({"model": model_id, "status": 200, "ms": ms, "error": str(data["error"].get("message", data["error"]))})
                    continue
                choice = (data.get("choices") or [{}])[0] or {}
                text = _content_to_text(choice.get("message") or {})
                if not text:
                    attempts.append({"model": model_id, "status": 200, "ms": ms, "error": "empty response"})
                    continue
                result = AIResult(
                    text=text,
                    model=data.get("model") or model_id,
                    latency_ms=round((time.perf_counter() - started_all) * 1000, 1),
                    usage=data.get("usage") or {},
                    attempts=attempts,
                )
                if json_mode:
                    parsed = extract_json(text)
                    if not isinstance(parsed, dict) or any(not parsed.get(k) for k in required_keys):
                        attempts.append({"model": model_id, "status": 200, "ms": ms, "error": "reply was not the requested JSON"})
                        best_effort = best_effort or result
                        continue
                if choice.get("finish_reason") == "length":
                    # Cut off at max_tokens: keep it as a last resort, but let the next model give a whole answer.
                    attempts.append({"model": model_id, "status": 200, "ms": ms, "error": "reply was cut off"})
                    best_effort = best_effort or result
                    continue
                attempts.append({"model": model_id, "status": 200, "ms": ms})
                return result

        if best_effort is not None:
            best_effort.latency_ms = round((time.perf_counter() - started_all) * 1000, 1)
            return best_effort

        raise AIUnavailable(_failure_message(attempts), attempts)


def _error_text(response: httpx.Response) -> str:
    try:
        body = response.json()
        error = body.get("error") or {}
        return str(error.get("message") or body)[:200]
    except Exception:
        return response.text[:200]


ai_client = OpenRouterClient()
