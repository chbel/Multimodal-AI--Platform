from app.core.config import settings


def test_root_and_docs(client):
    root = client.get("/").json()
    assert root["app"] == settings.APP_NAME and root["status"] == "running"
    assert client.get(f"{settings.API_PREFIX}/openapi.json").json()["info"]["title"] == settings.APP_NAME
    assert client.get(f"{settings.API_PREFIX}/docs").status_code == 200


def test_health_reports_ai_and_knowledge(client):
    data = client.get("/api/v1/health/").json()
    assert data["status"] == "healthy"
    assert data["ai"]["provider"] == "openrouter"
    assert data["ai"]["configured"] is False and data["ai"]["mode"] == "rules"
    assert data["knowledge"]["documents"] >= 1 and data["knowledge"]["chunks"] >= 1
    assert client.get("/api/v1/health/readiness").json()["ready"] is True
    assert client.get("/api/v1/health/liveness").json()["alive"] is True


def test_errors_use_one_shape(client):
    bad = client.post("/api/v1/vqa/", files={"file": ("x.png", b"not an image", "image/png")}, data={"question": "hi"})
    assert bad.status_code == 400 and bad.json() == {"error": True, "message": "Invalid image file", "status_code": 400, "path": "/api/v1/vqa/"}
    invalid = client.post("/api/v1/chat/", json={"messages": []})
    assert invalid.status_code == 422 and invalid.json()["error"] is True
