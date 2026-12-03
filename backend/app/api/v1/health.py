import os
import platform
from datetime import datetime, timezone

import psutil
from fastapi import APIRouter

from app.ai import ai_client, catalog
from app.core.config import settings
from app.knowledge import knowledge_base

router = APIRouter(prefix="/health", tags=["System"])


async def _ai_status() -> dict:
    configured = ai_client.configured
    if configured:
        await catalog.refresh()
    return {
        "provider": "openrouter",
        "configured": configured,
        "mode": "ai" if configured else "rules",
        "vision_chain": await catalog.chain(vision=True) if configured else [],
        "text_chain": await catalog.chain(vision=False) if configured else [],
        "free_models_available": len(catalog.cached_models()),
        "catalog_error": catalog.last_error(),
    }


@router.get("/")
async def health_check():
    memory = psutil.virtual_memory()
    ai = await _ai_status()
    return {
        "status": "healthy",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "mock_mode": not ai["configured"],
        "ai": ai,
        "knowledge": {"documents": len(knowledge_base.documents), "chunks": len(knowledge_base.chunks)},
        "runtime": "vercel" if os.getenv("VERCEL") else "local",
        "system": {
            "cpu_percent": psutil.cpu_percent(interval=0.05),
            "memory_percent": memory.percent,
            "memory_available_gb": round(memory.available / 1024**3, 2),
            "python": platform.python_version(),
        },
    }


@router.get("/detailed")
async def detailed_health_check():
    base = await health_check()
    base["configuration"] = {"env": settings.ENV, "timeout_s": settings.AI_TIMEOUT_SECONDS}
    base["system"].update({"platform": platform.platform(), "cpu_count": psutil.cpu_count()})
    return base


@router.get("/readiness")
async def readiness_check():
    return {"ready": True, "ai_configured": ai_client.configured}


@router.get("/liveness")
async def liveness_check():
    return {"alive": True, "timestamp": datetime.now(timezone.utc).isoformat()}
