import asyncio

import httpx

from app.ai import AIUnavailable, catalog, client as client_module
from app.ai.jsonutil import extract_json
from app.core.config import settings


def _run(coro):
    return asyncio.run(coro)


def test_fallback_to_next_model_on_rate_limit(monkeypatch):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [
                {"id": "a/one:free", "context_length": 10, "architecture": {"input_modalities": ["text"]}},
                {"id": "b/two:free", "context_length": 5, "architecture": {"input_modalities": ["text"]}},
            ]})
        model = __import__("json").loads(request.content)["model"]
        seen.append(model)
        if model == "a/one:free":
            return httpx.Response(429, json={"error": {"message": "rate limited"}})
        return httpx.Response(200, json={"model": model, "choices": [{"message": {"content": "hello"}}]})

    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    monkeypatch.setattr(settings, "OPENROUTER_API_KEY", "sk-test")
    monkeypatch.setattr(settings, "OPENROUTER_TEXT_MODELS", "a/one:free")
    monkeypatch.setattr(catalog, "_cache", catalog._Cache())

    result = _run(client_module.OpenRouterClient().complete([{"role": "user", "content": "hi"}]))
    assert result.text == "hello" and result.model == "b/two:free"
    assert seen == ["a/one:free", "b/two:free"]
    assert result.attempts[0]["status"] == 429


def _mock_two_models(monkeypatch, replies):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [
                {"id": "a/one:free", "context_length": 10, "architecture": {"input_modalities": ["text"]}},
                {"id": "b/two:free", "context_length": 5, "architecture": {"input_modalities": ["text"]}},
            ]})
        model = __import__("json").loads(request.content)["model"]
        seen.append(model)
        return httpx.Response(200, json={"model": model, "choices": [{"message": {"content": replies[model]}}]})

    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    monkeypatch.setattr(settings, "OPENROUTER_API_KEY", "sk-test")
    monkeypatch.setattr(settings, "OPENROUTER_TEXT_MODELS", "a/one:free")
    monkeypatch.setattr(catalog, "_cache", catalog._Cache())
    return seen


def test_invalid_json_moves_to_next_model(monkeypatch):
    seen = _mock_two_models(monkeypatch, {"a/one:free": "The user wants me to analyze...", "b/two:free": '{"caption": "a sign"}'})
    result = _run(client_module.OpenRouterClient().complete([], json_mode=True, required_keys=("caption",)))
    assert extract_json(result.text) == {"caption": "a sign"} and seen == ["a/one:free", "b/two:free"]
    assert result.attempts[0]["error"] == "reply was not the requested JSON"


def test_invalid_json_everywhere_returns_best_effort(monkeypatch):
    _mock_two_models(monkeypatch, {"a/one:free": "plain answer", "b/two:free": "another plain answer"})
    result = _run(client_module.OpenRouterClient().complete([], json_mode=True))
    assert result.text == "plain answer"


def test_missing_key_raises(monkeypatch):
    monkeypatch.setattr(settings, "OPENROUTER_API_KEY", "")
    try:
        _run(client_module.OpenRouterClient().complete([]))
    except AIUnavailable as exc:
        assert "OPENROUTER_API_KEY" in str(exc)
    else:
        raise AssertionError("expected AIUnavailable")


def test_extract_json_variants():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('Sure! {"a": {"b": "x}"}, } trailing') == {"a": {"b": "x}"}}
    assert extract_json("no json here") is None


def test_extract_json_repairs_truncated_reply():
    assert extract_json('{"caption": "A sign", "description": "The image fea') == {"caption": "A sign", "description": "The image fea"}
    assert extract_json('{"caption": "A sign", "objects": ["a", "b') == {"caption": "A sign", "objects": ["a", "b"]}
    assert extract_json('{"caption": "A sign", "desc') == {"caption": "A sign"}
    assert extract_json('{"x": "y", "a": [{"b": "c", "d') == {"x": "y", "a": [{"b": "c"}]}
