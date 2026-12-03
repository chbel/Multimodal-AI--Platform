"""Covers the endpoints the React console calls: RAG, agent, game, history, models."""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_rag_ingest_then_query_finds_note():
    ingest = client.post(
        "/api/v1/rag/ingest/markdown",
        data={"text": "Zephyr calibration requires a humidity check before handling."},
    )
    assert ingest.status_code == 200
    assert ingest.json()["num_splits"] == 1

    results = client.get("/api/v1/rag/query", params={"q": "zephyr calibration", "k": 2}).json()["results"]
    assert "Zephyr" in results[0]["chunk"]
    assert {"source", "chunk", "score", "reason"} <= set(results[0])


def test_agent_chat_returns_timed_trace_using_shared_knowledge():
    client.post("/api/v1/rag/ingest/markdown", data={"text": "Quokka protocol: scan the glyph first."})
    data = client.post("/api/v1/agent/chat", data={"prompt": "What evidence covers the quokka protocol?"}).json()
    tools = [step["tool"] for step in data["steps"]]
    assert tools == ["parse_intent", "knowledge_retrieval", "draft_response"]
    assert all(step["ms"] >= 1 for step in data["steps"])
    assert "Quokka" in data["content"]


def test_game_start_and_act_updates_state():
    start = client.post("/api/v1/game/start", json={"scenario": "archive", "persona": {"name": "Ada"}}).json()
    assert "Ada" in start["narrative"]
    assert start["choices"]

    act = client.post("/api/v1/game/act", json={"action": "scan glyph"}).json()
    assert act["branch_id"] == "glyph-scan-review"
    assert act["game_state"]["stats"]["mana"] == 45


def test_history_dag_and_models():
    dag = client.get("/api/v1/history/dag").json()
    assert len(dag["nodes"]) == 7 and len(dag["edges"]) == 7
    assert client.get("/api/v1/models/scan").json()["VLM"]
