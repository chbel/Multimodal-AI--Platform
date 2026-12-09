import pytest

from app.services.agent_service import safe_eval


def test_agent_runs_tools_then_answers(client, fake_ai):
    fake_ai.queue(
        {"thought": "look it up", "action": "search_knowledge", "input": {"query": "zephyr"}},
        {"thought": "compute", "action": "calculate", "input": {"expression": "12*4"}},
        {"thought": "remember", "action": "save_note", "input": {"title": "Result", "text": "12*4 = 48"}},
        {"thought": "done", "final_answer": "The answer is **48**."},
    )
    docs = [{"id": "n1", "title": "Zephyr protocol", "text": "Zephyr calibration needs 12 units times 4 cycles."}]
    data = client.post("/api/v1/agent/run", json={"task": "How many units for zephyr?", "documents": docs}).json()
    assert data["mode"] == "ai"
    assert [s["tool"] for s in data["steps"]] == ["search_knowledge", "calculate", "save_note", "final_answer"]
    assert "Zephyr protocol" in data["steps"][0]["output"]
    assert data["steps"][1]["output"] == "12*4 = 48"
    assert data["notes_created"] == [{"title": "Result", "text": "12*4 = 48"}]
    assert data["final_answer"] == "The answer is **48**."
    # the model saw each observation
    assert "Observation from calculate" in fake_ai.calls[2]["messages"][-1]["content"]


def test_agent_image_tool_uses_vision(client, fake_ai):
    fake_ai.queue({"action": "analyze_image", "input": {"question": "what is it?"}}, "A red square.", {"final_answer": "It is a red square."})
    data = client.post("/api/v1/agent/run", json={"task": "Describe", "image_data_url": "data:image/png;base64,AAAA"}).json()
    assert data["steps"][0]["output"] == "A red square."
    assert fake_ai.calls[1]["vision"] is True


def test_agent_offline_fallback(client):
    data = client.post("/api/v1/agent/chat", data={"prompt": "vercel deploy"}).json()
    assert data["mode"] == "rules" and data["steps"][0]["tool"] == "search_knowledge"


def test_safe_eval():
    assert safe_eval("sqrt(16) + 2^3") == 12
    with pytest.raises(ValueError):
        safe_eval("__import__('os').system('x')")


def test_safe_eval_refuses_huge_numbers_quickly():
    import time

    started = time.perf_counter()
    for expression in ("((10**100)**100)**100", "9**9**9**9", "1" * 600):
        with pytest.raises(ValueError):
            safe_eval(expression)
    assert time.perf_counter() - started < 0.5
    assert safe_eval("(210 / 120) ** 0.25") == pytest.approx(1.1501, abs=1e-4)
