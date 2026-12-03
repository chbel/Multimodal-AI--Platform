import json


def test_caption_uses_vision_model_and_parses_json(client, png, fake_ai):
    fake_ai.queue(
        {
            "caption": "A red square on a plain background.",
            "description": "A flat red field.",
            "objects": [{"name": "red square", "confidence": 0.9, "location": "center"}, "background"],
            "tags": ["red", "minimal"],
            "scene_type": "other",
            "text_in_image": "",
            "safety": {"is_safe": True, "notes": ""},
            "suggested_questions": ["Why red?"],
        }
    )
    data = client.post("/api/v1/caption/", files={"file": ("r.png", png("red"), "image/png")}).json()
    assert data["mode"] == "ai" and data["model_used"] == "fake/vision:free"
    assert data["caption"] == "A red square on a plain background."
    assert data["objects"] == ["red square", "background"]
    assert data["detections"][0]["confidence"] == 0.9
    assert data["image"]["width"] == 320 and data["image"]["average_color"] == "#ff0000"
    call = fake_ai.calls[0]
    assert call["vision"] is True
    content = call["messages"][0]["content"]
    assert content[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_caption_falls_back_to_rules_without_key(client, png):
    data = client.post("/api/v1/caption/", files={"file": ("b.png", png("blue"), "image/png")}).json()
    assert data["mode"] == "rules"
    assert "320x200" in data["caption"] and data["warnings"]


def test_vqa_multi_turn_sends_history(client, png, fake_ai):
    fake_ai.queue({"answer": "It is blue.", "reasoning": ["looked at pixels"], "evidence": ["uniform blue"], "confidence": 0.95})
    history = [{"role": "user", "content": "What is this?"}, {"role": "assistant", "content": "A blue rectangle."}]
    data = client.post(
        "/api/v1/vqa/",
        files={"file": ("b.png", png("blue"), "image/png")},
        data={"question": "And its color?", "history_json": json.dumps(history)},
    ).json()
    assert data["answer"] == "It is blue." and data["confidence"] == 0.95 and data["mode"] == "ai"
    roles = [m["role"] for m in fake_ai.calls[0]["messages"]]
    assert roles == ["system", "user", "assistant", "user"]


def test_vqa_rules_answer_size(client, png):
    data = client.post("/api/v1/vqa/", files={"file": ("x.png", png(), "image/png")}, data={"question": "What size is it?"}).json()
    assert data["mode"] == "rules" and "320x200" in data["answer"]
