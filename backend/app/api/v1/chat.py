from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.knowledge.index import documents_from_payload
from app.services import chat_service

router = APIRouter(prefix="/chat", tags=["NLP - Chat"])


class Message(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    model_config = {"protected_namespaces": ()}
    messages: List[Message] = Field(min_length=1)
    system_prompt: Optional[str] = None
    model: Optional[str] = None
    temperature: float = Field(default=0.6, ge=0.0, le=2.0)
    max_tokens: int = Field(default=900, ge=16, le=4000)
    use_knowledge: bool = False
    documents: List[Dict[str, Any]] = Field(default_factory=list, max_length=200, description="User documents [{id,title,text}] to ground on")
    stream: bool = False


@router.post("/")
async def chat_completion(request: ChatRequest):
    model = request.model if request.model and request.model not in ("qwen", "demo-qwen") else None
    return await chat_service.reply(
        [m.model_dump() for m in request.messages],
        system_prompt=request.system_prompt,
        use_knowledge=request.use_knowledge,
        documents=documents_from_payload(request.documents),
        model=model,
        temperature=request.temperature,
        max_tokens=request.max_tokens,
    )


@router.get("/models")
async def get_available_models():
    from app.ai import catalog

    models = await catalog.refresh()
    return {"models": [{"id": m.id, "name": m.name} for m in models] or [{"id": "auto", "name": "Automatic"}]}
