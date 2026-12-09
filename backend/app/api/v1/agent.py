from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Form, HTTPException
from pydantic import BaseModel, Field

from app.knowledge.index import documents_from_payload
from app.services.agent_service import run_agent

router = APIRouter()


class AgentRequest(BaseModel):
    task: str = Field(min_length=1, max_length=4000)
    documents: List[Dict[str, Any]] = Field(default_factory=list, max_length=200)
    image_data_url: Optional[str] = Field(default=None, description="data:image/...;base64,... (optional)")
    model: Optional[str] = None


@router.post("/run")
async def agent_run(request: AgentRequest):
    """Run the tool-using agent. Returns the final answer, a timed step trace and any notes it saved."""
    if request.image_data_url and not request.image_data_url.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="image_data_url must be a data:image/... URL")
    return await run_agent(request.task, documents=documents_from_payload(request.documents), image_data_url=request.image_data_url, model=request.model)


@router.post("/chat")
async def agent_chat(prompt: str = Form(...)):
    """Form-based shortcut for /agent/run."""
    return await run_agent(prompt)
