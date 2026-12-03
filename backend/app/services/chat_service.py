"""Conversational assistant, optionally grounded in the knowledge base."""
from __future__ import annotations

import time
from typing import Any, Dict, List, Optional

from app.ai import AIUnavailable, ai_client
from app.knowledge import Document, knowledge_base

SYSTEM = (
    "You are VisionQuest Assistant, a helpful, precise multimodal AI assistant. "
    "Use markdown for structure when it helps. If knowledge-base context is provided, prefer it and cite sources as [n]. "
    "If you are not sure, say so."
)


def _context_block(results: List[dict]) -> str:
    return "\n\n".join(f"[{i + 1}] {r['source']}:\n{r['chunk']}" for i, r in enumerate(results))


async def reply(
    messages: List[Dict[str, str]],
    *,
    system_prompt: Optional[str] = None,
    use_knowledge: bool = False,
    documents: Optional[List[Document]] = None,
    model: Optional[str] = None,
    temperature: float = 0.6,
    max_tokens: int = 900,
) -> Dict[str, Any]:
    started = time.perf_counter()
    turns = [m for m in messages if m.get("role") in ("user", "assistant") and str(m.get("content", "")).strip()][-12:]
    latest = next((m["content"] for m in reversed(turns) if m["role"] == "user"), "")
    sources: List[dict] = []
    system = system_prompt or SYSTEM
    if use_knowledge and latest:
        sources = knowledge_base.search(latest, k=4, extra=documents or [])
        if sources:
            system += "\n\nKnowledge-base context:\n" + _context_block(sources)

    try:
        result = await ai_client.complete(
            [{"role": "system", "content": system}, *turns], model=model, temperature=temperature, max_tokens=max_tokens
        )
        content, mode, model_used, attempts, usage = result.text, "ai", result.model, result.attempts, result.usage
    except AIUnavailable as exc:
        mode, model_used, attempts, usage = "rules", "rules:fallback", exc.attempts, {}
        if sources:
            content = f"_AI is unavailable, so here is the most relevant passage from **{sources[0]['source']}**:_\n\n{sources[0]['chunk']}"
        else:
            content = f"_AI is unavailable right now ({exc}). Add an OpenRouter API key to get real answers._"

    return {
        "message": {"role": "assistant", "content": content},
        "model": model_used,
        "model_used": model_used,
        "mode": mode,
        "sources": sources,
        "attempts": attempts,
        "usage": usage,
        "tokens_used": int((usage or {}).get("total_tokens") or 0),
        "finish_reason": "stop",
        "processing_time_ms": round((time.perf_counter() - started) * 1000, 1),
    }
