import json
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.services import vision_service
from app.utils.images import prepare_upload

router = APIRouter(prefix="/vqa", tags=["Vision - VQA"])


@router.post("/")
async def visual_question_answering(
    file: UploadFile = File(...),
    question: str = Form(...),
    lang: str = Form(default="en"),
    max_length: int = Form(default=100),
    history_json: Optional[str] = Form(default=None, description='Prior turns: [{"role":"user|assistant","content":"..."}]'),
    model: Optional[str] = Form(default=None),
):
    """Answer a question about the image. Pass history_json for multi-turn conversations about the same image."""
    q = (question or "").strip()
    if not q:
        raise HTTPException(status_code=400, detail="Question cannot be empty")
    if len(q) > 1000:
        raise HTTPException(status_code=400, detail="Question is too long (max 1000 characters)")
    try:
        history = json.loads(history_json) if history_json else []
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="history_json must be valid JSON")
    prepared = await prepare_upload(file)
    result = await vision_service.answer(prepared, q, history=history if isinstance(history, list) else [], model=model)
    result["language"] = lang
    return result
