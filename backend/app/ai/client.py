"""OpenRouter chat-completions client with automatic fallback across free models."""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import httpx

from app.ai import catalog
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
    text = (content or "").strip()
    if not text:  # reasoning models sometimes leave content empty and put everything in `reasoning`
        text = (message.get("reasoning") or "").strip()
    return text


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
    ) -> AIResult:
        if not self.configured:
            raise AIUnavailable("OPENROUTER_API_KEY is not set")

        models = await catalog.chain(vision=vision, preferred=model)
        json_capable = {m.id for m in catalog.cached_models() if m.json_mode}
        attempts: List[Dict[str, Any]] = []
        started_all = time.perf_counter()

        async with httpx.AsyncClient(timeout=httpx.Timeout(settings.AI_TIMEOUT_SECONDS, connect=10)) as client:
            for model_id in models:
                if deadline and time.monotonic() > deadline:
                    attempts.append({"model": model_id, "error": "skipped: request deadline reached"})
                    break
                payload: Dict[str, Any] = {
                    "model": model_id,
                    "messages": messages,
                    "max_tokens": max_tokens,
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
                choices = data.get("choices") or []
                text = _content_to_text((choices[0] if choices else {}).get("message") or {})
                if not text:
                    attempts.append({"model": model_id, "status": 200, "ms": ms, "error": "empty response"})
                    continue
                attempts.append({"model": model_id, "status": 200, "ms": ms})
                return AIResult(
                    text=text,
                    model=data.get("model") or model_id,
                    latency_ms=round((time.perf_counter() - started_all) * 1000, 1),
                    usage=data.get("usage") or {},
                    attempts=attempts,
                )

        summary = "; ".join(f"{a['model']}: {a.get('status', '')} {a.get('error', '')}".strip() for a in attempts)
        raise AIUnavailable(f"All free models failed or are rate-limited. {summary}", attempts)


def _error_text(response: httpx.Response) -> str:
    try:
        body = response.json()
        error = body.get("error") or {}
        return str(error.get("message") or body)[:200]
    except Exception:
        return response.text[:200]


ai_client = OpenRouterClient()
