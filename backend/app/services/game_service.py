"""AI game master for the text adventure.

The server is stateless: the client sends the full game state with every action and gets the next
state back. This keeps games alive across serverless instances and lets the browser save them.
"""
from __future__ import annotations

import copy
import re
from typing import Any, Dict, List, Optional

from app.ai import AIUnavailable, ai_client
from app.ai.jsonutil import extract_json

SETTINGS = {
    "archive": "a flooded underground archive of forbidden knowledge, lit by bioluminescent moss",
    "cyberpunk": "a rain-soaked neon megacity where corporations rule and memories can be stolen",
    "fantasy": "a high-fantasy kingdom on the edge of war, with a dragon awakening in the north",
    "space": "a derelict research starship drifting near a black hole, its AI behaving strangely",
    "mystery": "a 1920s seaside hotel where a famous guest has vanished during a storm",
}

GM_RULES = """You are the game master of an interactive text adventure. Write vivid second-person narration (90-160 words),
keep continuity with the story so far, make consequences real (risky actions can cost health; magic or tech costs mana),
and offer exactly 3 distinct, concrete choices. Never decide the player's actions for them.
Respond with ONLY a JSON object:
{
  "narrative": "...",
  "location": "short place name",
  "choices": ["...", "...", "..."],
  "delta": {"health": int change (-40..+30), "mana": int change (-30..+30), "gold": int change, "add_items": ["..."], "remove_items": ["..."]},
  "event": "3-6 word label for this story beat",
  "status": "playing" | "won" | "lost"
}"""


def _clamp(value: int, low: int = 0, high: int = 100) -> int:
    return max(low, min(high, value))


def new_state(setting_key: str, persona: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "setting_key": setting_key if setting_key in SETTINGS else "archive",
        "setting": SETTINGS.get(setting_key, setting_key if len(setting_key) > 12 else SETTINGS["archive"]),
        "persona": {"name": str(persona.get("name") or "Alex")[:40], "role": str(persona.get("role") or "explorer")[:40]},
        "turn": 0,
        "stats": {"health": 100, "mana": 50, "gold": 10},
        "inventory": ["old map", "lantern"],
        "location": "the beginning",
        "status": "playing",
        "branch_id": "start",
        "history": [],
        "timeline": [],
        "choices": [],
    }


def _apply(state: Dict[str, Any], data: Dict[str, Any], action: Optional[str]) -> Dict[str, Any]:
    state = copy.deepcopy(state)
    delta = data.get("delta") if isinstance(data.get("delta"), dict) else {}

    def as_int(value: Any, limit: int) -> int:
        try:
            return max(-limit, min(limit, int(value)))
        except (TypeError, ValueError):
            return 0

    stats = state["stats"]
    stats["health"] = _clamp(stats["health"] + as_int(delta.get("health"), 40))
    stats["mana"] = _clamp(stats["mana"] + as_int(delta.get("mana"), 30))
    stats["gold"] = max(0, stats.get("gold", 0) + as_int(delta.get("gold"), 500))
    removed = {str(i).lower() for i in delta.get("remove_items") or []}
    inventory = [i for i in state["inventory"] if i.lower() not in removed]
    for item in delta.get("add_items") or []:
        if str(item).strip() and str(item) not in inventory:
            inventory.append(str(item)[:40])
    state["inventory"] = inventory[:20]

    state["turn"] += 1
    state["location"] = str(data.get("location") or state["location"])[:60]
    status = str(data.get("status") or "playing")
    state["status"] = "lost" if stats["health"] <= 0 else status if status in ("playing", "won", "lost") else "playing"
    choices = [str(c)[:120] for c in data.get("choices") or [] if str(c).strip()][:3]
    state["choices"] = choices if state["status"] == "playing" else []

    event = str(data.get("event") or (action or "The story begins"))[:60]
    parent = state["timeline"][-1]["id"] if state["timeline"] else None
    node_id = f"t{state['turn']}"
    state["branch_id"] = re.sub(r"[^a-z0-9]+", "-", event.lower()).strip("-")[:40] or node_id
    state["timeline"].append({"id": node_id, "label": event, "parent": parent, "action": action, "location": state["location"], "stats": dict(stats)})

    if action:
        state["history"].append({"role": "player", "text": action})
    state["history"].append({"role": "ai", "text": str(data.get("narrative") or "")})
    state["history"] = state["history"][-40:]
    return state


def _rules_turn(state: Dict[str, Any], action: Optional[str]) -> Dict[str, Any]:
    """Small deterministic narrator used when no model is reachable."""
    text = (action or "").lower()
    if not action:
        return {
            "narrative": f"{state['persona']['name']} the {state['persona']['role']} arrives in {state['setting']}. Paths lead in every direction.",
            "location": "the entrance", "choices": ["Search the area", "Move deeper", "Rest and listen"], "delta": {}, "event": "Arrival",
        }
    if any(w in text for w in ("search", "look", "scan", "inspect")):
        return {"narrative": "You search carefully and find a small brass key hidden in the debris.", "location": state["location"],
                "choices": ["Use the key", "Move deeper", "Rest"], "delta": {"mana": -5, "add_items": ["brass key"]}, "event": "Found a key"}
    if any(w in text for w in ("fight", "attack", "run", "deeper", "enter", "open")):
        return {"narrative": "You push forward. Something lashes out from the dark and grazes you before retreating.", "location": "the deep passage",
                "choices": ["Chase it", "Search the area", "Retreat"], "delta": {"health": -15}, "event": "Ambushed in the dark"}
    return {"narrative": "You pause and recover your strength. The silence feels watchful.", "location": state["location"],
            "choices": ["Search the area", "Move deeper", "Call out"], "delta": {"health": 10, "mana": 10}, "event": "A moment of rest"}


def _story_context(state: Dict[str, Any]) -> str:
    recent = "\n".join(f"{'PLAYER' if h['role'] == 'player' else 'GM'}: {h['text']}" for h in state["history"][-8:])
    return (
        f"Setting: {state['setting']}\n"
        f"Player: {state['persona']['name']}, a {state['persona']['role']}\n"
        f"Turn {state['turn']} | Location: {state['location']} | Health {state['stats']['health']}/100 | "
        f"Mana {state['stats']['mana']}/100 | Gold {state['stats'].get('gold', 0)}\n"
        f"Inventory: {', '.join(state['inventory']) or 'empty'}\n\nStory so far:\n{recent or '(the story has not started)'}"
    )


def _whole_sentences(text: str) -> str:
    """A reply cut off at max_tokens ends mid-sentence; drop the unfinished tail if a full sentence remains."""
    text = text.strip()
    if not text or text[-1] in ".!?\"'”’…)":
        return text
    # Sentence ends: terminal punctuation, an optional closing quote, then whitespace.
    ends = [m.end() for m in re.finditer(r"[.!?…][\"'”’)]?(?=\s)", text)]
    return text[: ends[-1]] if ends else text


async def _turn(state: Dict[str, Any], action: Optional[str], model: Optional[str]) -> Dict[str, Any]:
    prompt = _story_context(state) + (
        f"\n\nThe player's action: {action}\nNarrate what happens next." if action else "\n\nWrite the opening scene and introduce a clear goal."
    )
    try:
        result = await ai_client.complete(
            [{"role": "system", "content": GM_RULES}, {"role": "user", "content": prompt}],
            # Reasoning models spend part of max_tokens thinking before they write, so leave room for both.
            model=model, json_mode=True, required_keys=("narrative", "choices"), max_tokens=3000, temperature=0.85,
        )
        data = extract_json(result.text) or {"narrative": result.text.strip(), "choices": [], "delta": {}}
        data["narrative"] = _whole_sentences(str(data.get("narrative") or ""))
        if not data.get("choices"):
            data["choices"] = ["Look around", "Press on", "Try something unexpected"]
        mode, model_used, attempts = "ai", result.model, result.attempts
    except AIUnavailable as exc:
        data, mode, model_used, attempts = _rules_turn(state, action), "rules", "rules:narrator", exc.attempts

    new = _apply(state, data, action)
    return {
        "narrative": str(data.get("narrative") or ""),
        "choices": new["choices"],
        "branch_id": new["branch_id"],
        "delta": data.get("delta") or {},
        "game_state": new,
        "mode": mode,
        "model_used": model_used,
        "attempts": attempts,
    }


class GameService:
    """Keeps a fallback in-process game for old clients that do not send state."""

    def __init__(self) -> None:
        self.game_state: Dict[str, Any] = new_state("archive", {"name": "Alex"})

    async def start_new_game(self, scenario: str, persona: Dict[str, Any], model: Optional[str] = None) -> Dict[str, Any]:
        response = await _turn(new_state(scenario, persona), None, model)
        self.game_state = response["game_state"]
        return response

    async def take_action(self, action: str, state: Optional[Dict[str, Any]] = None, model: Optional[str] = None) -> Dict[str, Any]:
        current = state if state and state.get("stats") else self.game_state
        if current.get("status") != "playing":
            return {"narrative": "This adventure is over. Start a new one.", "choices": [], "branch_id": current.get("branch_id"),
                    "delta": {}, "game_state": current, "mode": "rules", "model_used": None, "attempts": []}
        response = await _turn(current, action.strip()[:300] or "wait", model)
        self.game_state = response["game_state"]
        return response


def settings_catalog() -> List[Dict[str, str]]:
    return [{"id": key, "description": value} for key, value in SETTINGS.items()]
