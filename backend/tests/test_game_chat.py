def test_game_is_stateless_and_clamped(client, fake_ai):
    fake_ai.queue(
        {"narrative": "You wake in the archive.", "location": "Archive gate", "choices": ["A", "B", "C"], "delta": {}, "event": "Awakening"},
        {"narrative": "A trap!", "location": "Hall", "choices": ["Run", "Hide", "Fight"], "delta": {"health": -500, "add_items": ["rope"]}, "event": "Trap sprung"},
    )
    start = client.post("/api/v1/game/start", json={"scenario": "archive", "persona": {"name": "Ada", "role": "scholar"}}).json()
    state = start["game_state"]
    assert start["mode"] == "ai" and state["turn"] == 1 and state["persona"]["name"] == "Ada"
    act = client.post("/api/v1/game/act", json={"action": "open the door", "state": state}).json()
    new = act["game_state"]
    assert new["stats"]["health"] == 60  # delta clamped to -40
    assert "rope" in new["inventory"] and new["location"] == "Hall"
    assert [n["parent"] for n in new["timeline"]] == [None, "t1"]
    assert new["history"][-2] == {"role": "player", "text": "open the door"}


def test_game_rules_fallback(client):
    start = client.post("/api/v1/game/start", json={"scenario": "space", "persona": {"name": "Kai"}}).json()
    assert start["mode"] == "rules" and len(start["choices"]) == 3
    act = client.post("/api/v1/game/act", json={"action": "search the room", "state": start["game_state"]}).json()
    assert "brass key" in act["game_state"]["inventory"]
    assert client.get("/api/v1/game/settings").json()["settings"]


def test_chat_with_knowledge(client, fake_ai):
    fake_ai.queue("Deploy with Vercel [1].")
    data = client.post("/api/v1/chat/", json={"messages": [{"role": "user", "content": "how to deploy on vercel"}], "use_knowledge": True}).json()
    assert data["message"]["content"] == "Deploy with Vercel [1]." and data["sources"]
    assert "Knowledge-base context" in fake_ai.calls[0]["messages"][0]["content"]


def test_chat_without_ai_explains(client):
    data = client.post("/api/v1/chat/", json={"messages": [{"role": "user", "content": "hello"}]}).json()
    assert data["mode"] == "rules" and "OPENROUTER_API_KEY" in data["message"]["content"]


def test_history_dag(client):
    dag = client.get("/api/v1/history/dag").json()
    assert len(dag["nodes"]) == 7 and len(dag["edges"]) == 7


def test_cut_off_narrative_ends_on_a_whole_sentence():
    from app.services.game_service import _whole_sentences

    assert _whole_sentences('Water rises. "Run!" she says. Your old') == 'Water rises. "Run!" she says.'
    assert _whole_sentences("The door opens.") == "The door opens."
    assert _whole_sentences("no full sentence yet") == "no full sentence yet"
