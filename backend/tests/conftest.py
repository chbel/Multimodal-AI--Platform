import io
import json
import os
from typing import Any, Callable, Dict, List, Union

import pytest
from fastapi.testclient import TestClient
from PIL import Image

os.environ["OPENROUTER_API_KEY"] = ""  # tests never call the real API

from app.ai import AIResult, ai_client  # noqa: E402
from app.ai.client import OpenRouterClient  # noqa: E402
from app.main import app  # noqa: E402

Reply = Union[str, Dict[str, Any], Callable[[List[Dict[str, Any]]], Union[str, Dict[str, Any]]]]


@pytest.fixture(autouse=True)
def _no_rate_limit(monkeypatch):
    """Tests send many requests from one client; test_security turns the limit back on where it is tested."""
    from app.core.config import settings
    from app.core.security import rate_limiter

    monkeypatch.setattr(settings, "RATE_LIMIT_PER_MINUTE", 0)
    rate_limiter.reset()


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture
def png() -> Callable[..., io.BytesIO]:
    def make(color: str = "red", size=(320, 200)) -> io.BytesIO:
        buffer = io.BytesIO()
        Image.new("RGB", size, color=color).save(buffer, format="PNG")
        buffer.seek(0)
        return buffer

    return make


class FakeAI:
    """Scripted replacement for the OpenRouter client: returns queued replies and records every call."""

    def __init__(self) -> None:
        self.replies: List[Reply] = []
        self.calls: List[Dict[str, Any]] = []

    def queue(self, *replies: Reply) -> "FakeAI":
        self.replies.extend(replies)
        return self

    async def complete(self, messages, **kwargs) -> AIResult:
        self.calls.append({"messages": list(messages), **kwargs})
        reply = self.replies.pop(0) if self.replies else "ok"
        if callable(reply):
            reply = reply(messages)
        text = reply if isinstance(reply, str) else json.dumps(reply)
        model = "fake/vision:free" if kwargs.get("vision") else "fake/text:free"
        return AIResult(text=text, model=model, latency_ms=5.0, attempts=[{"model": model, "status": 200}])


@pytest.fixture
def fake_ai(monkeypatch) -> FakeAI:
    fake = FakeAI()
    monkeypatch.setattr(OpenRouterClient, "configured", property(lambda self: True))
    monkeypatch.setattr(ai_client, "complete", fake.complete)
    return fake
