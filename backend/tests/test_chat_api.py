from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_chat_basic():
    response = client.post("/api/v1/chat/", json={"messages": [{"role": "user", "content": "Hello"}], "model": "demo-qwen"})
    assert response.status_code == 200
    data = response.json()
    assert data["message"]["role"] == "assistant"
    assert data["message"]["content"]


def test_chat_with_history():
    response = client.post(
        "/api/v1/chat/",
        json={
            "messages": [
                {"role": "user", "content": "My name is Sam"},
                {"role": "assistant", "content": "Nice to meet you, Sam!"},
                {"role": "user", "content": "Do you remember my name?"},
            ],
            "model": "demo-qwen",
        },
    )
    assert response.status_code == 200
    assert "remember" in response.json()["message"]["content"].lower()


def test_get_models():
    response = client.get("/api/v1/chat/models")
    assert response.status_code == 200
    assert response.json()["models"]
