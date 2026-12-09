"""Retrieval-augmented answers with numbered citations."""
from __future__ import annotations

import re
import time
from typing import Any, Dict, List, Optional

from app.ai import AIUnavailable, ai_client
from app.knowledge import Document, knowledge_base

PROMPT = """Answer the question using ONLY the numbered context passages below.
Cite every claim with the passage number in square brackets, like [1] or [2][3].
If the passages do not contain the answer, say exactly what is missing. Use concise markdown.

Context:
{context}

Question: {question}"""


def _prose(chunk: str) -> List[str]:
    """Readable sentences from a markdown chunk: tables, code blocks and headings are left out."""
    lines, in_code = [], False
    for line in chunk.splitlines():
        stripped = line.strip()
        if stripped.startswith("```"):
            in_code = not in_code
            continue
        if in_code or not stripped or stripped.startswith(("|", "#", ">")):
            continue
        lines.append(re.sub(r"^([-*]|\d+\.)\s+", "", stripped))
    text = re.sub(r"\*\*|__|`", "", " ".join(lines))
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)  # keep link text, drop the URL
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 2]


def _extractive(question: str, results: List[dict]) -> str:
    """Without a model: the sentence that shares the most words with the question, from each of the top passages."""
    terms = {t for t in re.findall(r"[a-z0-9]+", question.lower()) if len(t) > 3}
    best: List[str] = []
    for number, result in enumerate(results[:3], start=1):
        scored = [(len(terms & set(re.findall(r"[a-z0-9]+", s.lower()))), s) for s in _prose(result["chunk"])]
        hits, sentence = max(scored, default=(0, ""), key=lambda pair: pair[0])
        if hits:
            best.append(f"- {sentence} [{number}]")
    return "\n".join(best) or "No passage in the knowledge base matches this question."


async def answer(question: str, *, k: int = 5, documents: Optional[List[Document]] = None, model: Optional[str] = None) -> Dict[str, Any]:
    started = time.perf_counter()
    results = knowledge_base.search(question, k=k, extra=documents or [])
    if not results:
        return {
            "answer": "I couldn't find anything in the knowledge base about that. Try different words, or add a document that covers it.",
            "sources": [],
            "mode": "retrieval",
            "model_used": None,
            "attempts": [],
            "latency_ms": round((time.perf_counter() - started) * 1000, 1),
        }
    context = "\n\n".join(f"[{i + 1}] ({r['source']})\n{r['chunk']}" for i, r in enumerate(results))
    try:
        result = await ai_client.complete(
            [{"role": "user", "content": PROMPT.format(context=context, question=question)}], model=model, temperature=0.2, max_tokens=900
        )
        text, mode, model_used, attempts = result.text, "ai", result.model, result.attempts
    except AIUnavailable as exc:
        text, mode, model_used, attempts = _extractive(question, results), "extractive", "rules:extractive", exc.attempts
    cited = sorted({int(n) for n in re.findall(r"\[(\d+)\]", text) if 0 < int(n) <= len(results)})
    return {
        "answer": text,
        "sources": results,
        "cited": cited,
        "mode": mode,
        "model_used": model_used,
        "attempts": attempts,
        "latency_ms": round((time.perf_counter() - started) * 1000, 1),
    }
