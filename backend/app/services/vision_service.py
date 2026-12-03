"""Image captioning and visual question answering backed by OpenRouter vision models."""
from __future__ import annotations

import time
from typing import Any, Dict, List, Optional

from app.ai import AIUnavailable, ai_client
from app.ai.jsonutil import extract_json
from app.utils.images import PreparedImage, image_content

CAPTION_PROMPT = """You are the vision module of VisionQuest. Look at the image carefully and respond with ONLY a JSON object:
{
  "caption": "one vivid sentence (max {max_words} words) describing the image",
  "description": "3-5 sentences: subjects, setting, composition, notable details, mood",
  "objects": [{"name": "object", "confidence": 0.0-1.0, "location": "where in the image"}],
  "tags": ["5-10 short keywords"],
  "scene_type": "photo | screenshot | diagram | chart | document | artwork | other",
  "text_in_image": "all readable text, verbatim, or empty string",
  "safety": {"is_safe": true, "notes": "anything sensitive, or empty"},
  "suggested_questions": ["3 interesting questions a user could ask about this image"]
}
List up to 10 objects, most important first. Do not invent text that is not visible."""

VQA_PROMPT = """You are the visual question answering module of VisionQuest. Answer the user's question about the image.
Respond with ONLY a JSON object:
{
  "answer": "direct, specific answer (markdown allowed)",
  "reasoning": ["2-4 short steps: what you looked at and how you concluded"],
  "evidence": ["specific visual details that support the answer"],
  "confidence": 0.0-1.0
}
If the image does not contain the answer, say so plainly and lower the confidence."""


def _rules_caption(prepared: PreparedImage) -> Dict[str, Any]:
    meta = prepared.metadata()
    orientation = "wide" if prepared.width > prepared.height else "tall" if prepared.height > prepared.width else "square"
    tone = "bright" if meta["brightness"] >= 128 else "dark"
    return {
        "caption": f"A {tone} {orientation} {prepared.format} image ({prepared.width}x{prepared.height}) with average color {meta['average_color']}.",
        "description": "No AI vision model was reachable, so this description is computed from pixel statistics only.",
        "objects": [],
        "tags": [orientation, tone, prepared.format.lower()],
        "scene_type": "unknown",
        "text_in_image": "",
        "safety": {"is_safe": True, "notes": "not analyzed"},
        "suggested_questions": ["What size is this image?", "What is the dominant color?"],
    }


async def caption(prepared: PreparedImage, *, max_words: int = 30, model: Optional[str] = None) -> Dict[str, Any]:
    started = time.perf_counter()
    meta = prepared.metadata()
    warnings: List[str] = []
    try:
        result = await ai_client.complete(
            [{"role": "user", "content": image_content(prepared.data_url, CAPTION_PROMPT.replace("{max_words}", str(max_words)))}],
            vision=True,
            model=model,
            json_mode=True,
            required_keys=("caption",),
            max_tokens=2500,
            temperature=0.2,
        )
        parsed = extract_json(result.text) or {}
        if not parsed.get("caption"):
            parsed = {**_rules_caption(prepared), "caption": result.text.strip()[:400], "description": result.text.strip()}
            warnings.append("Model did not return structured JSON; showing its raw text.")
        mode, model_used, attempts = "ai", result.model, result.attempts
    except AIUnavailable as exc:
        parsed, mode, model_used, attempts = _rules_caption(prepared), "rules", "rules:pillow-statistics", exc.attempts
        warnings.append(str(exc))

    objects = []
    for item in parsed.get("objects") or []:
        if isinstance(item, str):
            objects.append({"name": item, "confidence": None, "location": ""})
        elif isinstance(item, dict) and item.get("name"):
            conf = item.get("confidence")
            objects.append({"name": str(item["name"]), "confidence": float(conf) if isinstance(conf, (int, float)) else None, "location": str(item.get("location") or "")})
    safety = parsed.get("safety") if isinstance(parsed.get("safety"), dict) else {}
    confidences = [o["confidence"] for o in objects if o["confidence"] is not None]
    return {
        "caption": str(parsed.get("caption", "")).strip(),
        "description": str(parsed.get("description", "")).strip(),
        "objects": [o["name"] for o in objects],
        "detections": objects,
        "tags": [str(t) for t in parsed.get("tags") or []][:12],
        "scene_type": str(parsed.get("scene_type") or "other"),
        "text_in_image": str(parsed.get("text_in_image") or ""),
        "suggested_questions": [str(q) for q in parsed.get("suggested_questions") or []][:4],
        "is_safe": bool(safety.get("is_safe", True)),
        "safety_notes": str(safety.get("notes") or ""),
        "safety_score": 0.99 if safety.get("is_safe", True) else 0.2,
        "confidence": round(sum(confidences) / len(confidences), 2) if confidences else (0.8 if mode == "ai" else 0.3),
        "image": meta,
        "dominant_colors": meta["dominant_colors"],
        "mode": mode,
        "model": model_used,
        "model_used": model_used,
        "attempts": attempts,
        "processing_time_ms": round((time.perf_counter() - started) * 1000, 1),
        "warnings": warnings,
    }


def _rules_vqa(prepared: PreparedImage, question: str) -> Dict[str, Any]:
    meta = prepared.metadata()
    q = question.lower()
    if "color" in q or "colour" in q:
        answer = f"The average color is {meta['average_color']}; dominant colors are {', '.join(meta['dominant_colors'])}."
    elif any(word in q for word in ("size", "resolution", "dimension", "big", "large")):
        answer = f"The image is {prepared.width}x{prepared.height} pixels ({meta['size_kb']} KB, {prepared.format})."
    elif "bright" in q or "dark" in q:
        answer = f"Mean brightness is {meta['brightness']}/255, so the image is {'bright' if meta['brightness'] >= 128 else 'dark'}."
    else:
        answer = "No AI vision model is reachable right now, so I can only answer questions about color, size and brightness."
    return {
        "answer": answer,
        "reasoning": ["AI unavailable: answered from pixel statistics computed with Pillow."],
        "evidence": [f"resolution={prepared.width}x{prepared.height}", f"avg_color={meta['average_color']}", f"brightness={meta['brightness']}"],
        "confidence": 0.9 if "No AI" not in answer else 0.1,
    }


async def answer(
    prepared: PreparedImage,
    question: str,
    *,
    history: Optional[List[Dict[str, str]]] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    started = time.perf_counter()
    messages: List[Dict[str, Any]] = [{"role": "system", "content": VQA_PROMPT}]
    turns = [t for t in (history or []) if t.get("role") in ("user", "assistant") and t.get("content")][-6:]
    first_question = turns[0]["content"] if turns and turns[0]["role"] == "user" else question
    # The image is attached to the first user turn; follow-ups refer back to it.
    messages.append({"role": "user", "content": image_content(prepared.data_url, f"Question: {first_question}")})
    for turn in turns[1:]:
        messages.append({"role": turn["role"], "content": turn["content"]})
    if turns:
        messages.append({"role": "user", "content": f"Question: {question}"})

    warnings: List[str] = []
    try:
        result = await ai_client.complete(messages, vision=True, model=model, json_mode=True, required_keys=("answer",), max_tokens=1800, temperature=0.2)
        parsed = extract_json(result.text) or {"answer": result.text.strip(), "reasoning": [], "evidence": [], "confidence": 0.6}
        mode, model_used, attempts = "ai", result.model, result.attempts
    except AIUnavailable as exc:
        parsed, mode, model_used, attempts = _rules_vqa(prepared, question), "rules", "rules:pillow-statistics", exc.attempts
        warnings.append(str(exc))

    confidence = parsed.get("confidence")
    return {
        "answer": str(parsed.get("answer", "")).strip(),
        "raw_answer": str(parsed.get("answer", "")).strip(),
        "question": question,
        "language": "en",
        "reasoning": [str(r) for r in parsed.get("reasoning") or []],
        "evidence": [str(e) for e in parsed.get("evidence") or []],
        "confidence": max(0.0, min(1.0, float(confidence))) if isinstance(confidence, (int, float)) else 0.6,
        "mode": mode,
        "model_used": model_used,
        "attempts": attempts,
        "latency_ms": round((time.perf_counter() - started) * 1000, 1),
        "warnings": warnings,
    }
