"""Abuse protection: free models only, admin-only server index, rate limit, image size limit, quiet errors."""
import asyncio
import io

from PIL import Image

from app.ai import catalog
from app.core.config import settings
from app.core.security import RateLimiter


def _live(monkeypatch, *ids):
    async def refresh(force=False):
        return [catalog.ModelInfo(id=i, name=i, context_length=1, vision=True, tools=False, json_mode=False) for i in ids]

    monkeypatch.setattr(catalog, "refresh", refresh)
    monkeypatch.setattr(settings, "OPENROUTER_TEXT_MODELS", "a/listed:free")


def test_paid_or_unlisted_model_choice_is_ignored(monkeypatch):
    _live(monkeypatch, "a/listed:free", "b/other:free")
    for choice in ("openai/gpt-5", "anthropic/claude-opus", "c/unlisted:free"):
        models = asyncio.run(catalog.chain(vision=False, preferred=choice))
        assert choice not in models and models == ["a/listed:free", "b/other:free"]
    assert asyncio.run(catalog.chain(vision=False, preferred="b/other:free"))[0] == "b/other:free"


def test_configured_paid_and_excluded_models_are_never_used(monkeypatch):
    _live(monkeypatch, "a/listed:free", "scaledown/toolcall:free")
    monkeypatch.setattr(settings, "OPENROUTER_TEXT_MODELS", "openai/gpt-5,a/listed:free")
    assert asyncio.run(catalog.chain(vision=False)) == ["a/listed:free"]


def test_server_index_writes_need_the_admin_token(client, monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_TOKEN", "")
    off = client.post("/api/v1/rag/ingest/markdown", data={"text": "x"})
    assert off.status_code == 403 and "browser" in off.json()["message"]
    monkeypatch.setattr(settings, "ADMIN_TOKEN", "s3cret")
    assert client.post("/api/v1/rag/ingest/markdown", data={"text": "x"}, headers={"X-Admin-Token": "wrong"}).status_code == 401
    assert client.delete("/api/v1/rag/documents/anything").status_code == 401


def test_describe_image_does_not_store_anything(client, png):
    before = len(client.get("/api/v1/rag/documents").json()["documents"])
    response = client.post("/api/v1/rag/describe-image", files={"file": ("red.png", png(), "image/png")})
    assert response.status_code == 200 and response.json()["document"]["title"] == "Image: red.png"
    assert len(client.get("/api/v1/rag/documents").json()["documents"]) == before


def test_too_many_documents_in_one_request(client):
    docs = [{"title": str(i), "text": "x"} for i in range(201)]
    assert client.post("/api/v1/rag/search", json={"query": "x", "documents": docs}).status_code == 422


def test_rate_limit_per_visitor(client, monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_PER_MINUTE", 2)
    send = lambda ip: client.post("/api/v1/chat/", json={"messages": [{"role": "user", "content": "hi"}]}, headers={"X-Forwarded-For": ip})  # noqa: E731
    assert [send("1.1.1.1").status_code for _ in range(3)] == [200, 200, 429]
    assert send("2.2.2.2").status_code == 200  # another visitor is not affected
    assert client.get("/api/v1/health/").status_code == 200  # reads are never limited
    blocked = send("1.1.1.1")
    assert int(blocked.headers["Retry-After"]) > 0 and "per minute" in blocked.json()["message"]


def test_rate_limiter_window_slides():
    limiter = RateLimiter()
    assert [limiter.retry_after("ip", 2, now=t) for t in (0, 1, 2)] == [0, 0, 59]
    assert limiter.retry_after("ip", 2, now=60.5) == 0


def test_decompression_bomb_is_refused(client):
    buffer = io.BytesIO()
    Image.new("1", (9000, 5000)).save(buffer, format="PNG")  # 45 MP, but only a few KB on disk
    buffer.seek(0)
    response = client.post("/api/v1/caption/", files={"file": ("bomb.png", buffer, "image/png")})
    assert response.status_code == 413 and "40 megapixels" in response.json()["message"]


def test_validation_errors_do_not_echo_the_request(client):
    secret = "my-private-text-" * 10
    response = client.post("/api/v1/rag/search", json={"query": "", "documents": [{"text": secret}]})
    assert response.status_code == 422 and secret not in response.text


def test_health_does_not_fingerprint_the_server(client):
    system = client.get("/api/v1/health/").json()["system"]
    assert "python" not in system and "platform" not in client.get("/api/v1/health/detailed").json()["system"]
