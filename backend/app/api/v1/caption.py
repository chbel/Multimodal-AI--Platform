from typing import Optional

from fastapi import APIRouter, File, Form, Query, UploadFile

from app.services import vision_service
from app.utils.images import prepare_upload

router = APIRouter(prefix="/caption", tags=["Vision - Caption"])


@router.post("/")
async def generate_caption(
    file: UploadFile = File(...),
    max_length: int = Query(30, ge=8, le=120, description="Max words in the one-line caption"),
    model: Optional[str] = Form(None, description="OpenRouter model id, or 'auto'"),
    num_beams: int = Query(3, ge=1, le=10, description="Kept for API compatibility"),
    temperature: float = Query(1.0, ge=0.1, le=2.0, description="Kept for API compatibility"),
):
    """Caption + structured scene analysis (objects, tags, OCR text, safety) from a vision model."""
    prepared = await prepare_upload(file)
    return await vision_service.caption(prepared, max_words=max_length, model=model)
