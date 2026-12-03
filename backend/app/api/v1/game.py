from typing import Any, Dict, Optional

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services.game_service import GameService, settings_catalog

router = APIRouter()
game_service = GameService()


class NewGameRequest(BaseModel):
    scenario: str = "archive"
    persona: Dict[str, Any] = Field(default_factory=dict)
    model: Optional[str] = None


class ActionRequest(BaseModel):
    action: str = Field(min_length=1, max_length=300)
    state: Optional[Dict[str, Any]] = Field(default=None, description="Full game state from the previous response")
    model: Optional[str] = None


@router.get("/settings")
async def list_settings():
    return {"settings": settings_catalog()}


@router.post("/start")
async def start_game(request: NewGameRequest):
    """Start a new adventure. The AI game master writes the opening scene."""
    return await game_service.start_new_game(request.scenario, request.persona, request.model)


@router.post("/act")
async def game_act(request: ActionRequest):
    """Apply a player action. Send the latest game_state back as `state` to keep the game stateless."""
    return await game_service.take_action(request.action, request.state, request.model)


@router.get("/state")
async def get_state():
    return game_service.game_state
