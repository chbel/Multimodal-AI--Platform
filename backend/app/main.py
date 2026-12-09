"""VisionQuest API: multimodal AI (vision, chat, RAG, agent, adventure) behind one FastAPI app."""

import logging
import time
from contextlib import asynccontextmanager
from typing import Any, Dict

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1 import agent, caption, chat, game, health, history, models, rag, vqa
from app.core.config import settings
from app.core.security import client_ip, rate_limiter

logging.basicConfig(
    level=logging.DEBUG if settings.DEBUG else logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting %s v%s (AI %s)", settings.APP_NAME, settings.APP_VERSION, "enabled" if settings.ai_enabled else "disabled: no OPENROUTER_API_KEY")
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Multimodal AI platform: image captioning, visual Q&A, grounded chat, BM25 RAG, a tool-using agent and an AI game master.",
    lifespan=lifespan,
    openapi_url=f"{settings.API_PREFIX}/openapi.json",
    docs_url=f"{settings.API_PREFIX}/docs",
    redoc_url=f"{settings.API_PREFIX}/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["*"],
)


# Only POST requests reach the AI models; reads (health, model list, docs) are not limited.
RATE_LIMITED_PATHS = ("/caption", "/vqa", "/chat", "/rag/answer", "/rag/describe-image", "/agent", "/game")


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    limit = settings.RATE_LIMIT_PER_MINUTE
    path = request.url.path.removeprefix(settings.API_PREFIX)
    if limit > 0 and request.method == "POST" and path.startswith(RATE_LIMITED_PATHS):
        wait = rate_limiter.retry_after(client_ip(request), limit)
        if wait:
            return JSONResponse(
                status_code=429,
                headers={"Retry-After": str(wait)},
                content={"error": True, "message": f"Too many AI requests: the limit is {limit} per minute. Try again in {wait} s.", "status_code": 429, "path": request.url.path},
            )
    return await call_next(request)


@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    start_time = time.time()
    response = await call_next(request)
    response.headers["X-Process-Time"] = f"{time.time() - start_time:.4f}"
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": True, "message": exc.detail, "status_code": exc.status_code, "path": str(request.url.path)},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(p) for p in first.get("loc", []) if p != "body")
    return JSONResponse(
        status_code=422,
        content={"error": True, "message": f"{field}: {first.get('msg', 'invalid request')}", "status_code": 422, "path": str(request.url.path), "details": [{k: v for k, v in e.items() if k in ("loc", "msg", "type")} for e in exc.errors()]},
    )


@app.exception_handler(Exception)
async def general_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled exception: %s", exc, exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"error": True, "message": "Internal server error", "status_code": 500, "path": str(request.url.path)},
    )


app.include_router(health.router, prefix=settings.API_PREFIX, tags=["health"])
app.include_router(caption.router, prefix=settings.API_PREFIX)
app.include_router(vqa.router, prefix=settings.API_PREFIX)
app.include_router(chat.router, prefix=settings.API_PREFIX)
app.include_router(models.router, prefix=f"{settings.API_PREFIX}/models", tags=["models"])
app.include_router(rag.router, prefix=f"{settings.API_PREFIX}/rag", tags=["rag"])
app.include_router(history.router, prefix=f"{settings.API_PREFIX}/history", tags=["history"])
app.include_router(agent.router, prefix=f"{settings.API_PREFIX}/agent", tags=["agent"])
app.include_router(game.router, prefix=f"{settings.API_PREFIX}/game", tags=["game"])


@app.get("/")
async def root() -> Dict[str, Any]:
    return {
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "status": "running",
        "ai_enabled": settings.ai_enabled,
        "docs_url": f"{settings.API_PREFIX}/docs",
        "health_url": f"{settings.API_PREFIX}/health/",
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=settings.API_HOST, port=settings.API_PORT, reload=settings.DEBUG)
