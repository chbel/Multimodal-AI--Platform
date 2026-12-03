"""Live catalog of OpenRouter free models, cached per process.

Free models on OpenRouter come and go, so the backend asks OpenRouter which `:free`
models exist right now and builds a fallback chain from them (preferred ones first).
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import httpx

from app.core.config import settings

CACHE_SECONDS = 3600


@dataclass
class ModelInfo:
    id: str
    name: str
    context_length: int
    vision: bool
    tools: bool
    json_mode: bool

    def as_dict(self) -> Dict[str, Any]:
        return self.__dict__.copy()


@dataclass
class _Cache:
    models: List[ModelInfo] = field(default_factory=list)
    fetched_at: float = 0.0
    error: Optional[str] = None


_cache = _Cache()


def _split(value: str) -> List[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


async def refresh(force: bool = False) -> List[ModelInfo]:
    if not force and _cache.models and time.time() - _cache.fetched_at < CACHE_SECONDS:
        return _cache.models
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(f"{settings.OPENROUTER_BASE_URL}/models")
            response.raise_for_status()
            data = response.json().get("data", [])
    except Exception as exc:  # network down, OpenRouter unavailable: keep using configured defaults
        _cache.error = f"Could not load OpenRouter model list: {exc}"
        return _cache.models

    models: List[ModelInfo] = []
    for item in data:
        model_id = item.get("id", "")
        if not model_id.endswith(":free"):
            continue
        modalities = (item.get("architecture") or {}).get("input_modalities") or []
        params = item.get("supported_parameters") or []
        models.append(
            ModelInfo(
                id=model_id,
                name=item.get("name") or model_id,
                context_length=int(item.get("context_length") or 0),
                vision="image" in modalities,
                tools="tools" in params,
                json_mode="response_format" in params,
            )
        )
    models.sort(key=lambda m: m.context_length, reverse=True)
    _cache.models, _cache.fetched_at, _cache.error = models, time.time(), None
    return models


def cached_models() -> List[ModelInfo]:
    return _cache.models


def last_error() -> Optional[str]:
    return _cache.error


async def chain(vision: bool, preferred: Optional[str] = None, limit: int = 4) -> List[str]:
    """Ordered list of model ids to try: explicit choice, configured preferences, then live free models."""
    configured = _split(settings.OPENROUTER_VISION_MODELS if vision else settings.OPENROUTER_TEXT_MODELS)
    live = await refresh()
    live_ids = {m.id for m in live}
    capable = [m.id for m in live if m.vision] if vision else [m.id for m in live]

    ordered: List[str] = []
    for model_id in ([preferred] if preferred and preferred != "auto" else []) + configured + capable:
        # Skip configured models that OpenRouter no longer lists (when we do have a live list).
        if live_ids and model_id not in live_ids and model_id != preferred:
            continue
        if model_id not in ordered:
            ordered.append(model_id)
    return ordered[:limit] or configured[:limit]
