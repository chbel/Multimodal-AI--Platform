from fastapi import APIRouter

from app.ai import ai_client, catalog
from app.core.config import settings

router = APIRouter()


@router.get("/ai")
async def ai_models(refresh: bool = False):
    """Free OpenRouter models available right now, with capabilities, and the fallback chains in use."""
    models = await catalog.refresh(force=refresh)
    return {
        "configured": ai_client.configured,
        "models": [m.as_dict() for m in models],
        "vision_chain": await catalog.chain(vision=True),
        "text_chain": await catalog.chain(vision=False),
        "preferred": {"vision": settings.OPENROUTER_VISION_MODELS.split(","), "text": settings.OPENROUTER_TEXT_MODELS.split(",")},
        "error": catalog.last_error(),
    }


@router.get("/scan")
async def scan_models():
    """Kept for compatibility: models are served by OpenRouter, nothing is loaded locally."""
    models = await catalog.refresh()
    return {
        "LLM": [{"name": m.id, "path": "openrouter", "size_gb": 0.0} for m in models if not m.vision],
        "VLM": [{"name": m.id, "path": "openrouter", "size_gb": 0.0} for m in models if m.vision],
    }


@router.get("/loaded")
async def get_loaded():
    return {m: "remote (OpenRouter)" for m in await catalog.chain(vision=False)}
