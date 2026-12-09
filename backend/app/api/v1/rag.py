import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from app.core.security import require_admin
from app.knowledge import Document, knowledge_base
from app.knowledge.index import documents_from_payload
from app.services import rag_service, vision_service
from app.utils.images import prepare_upload

router = APIRouter()
MAX_DOCUMENTS = 200
admin_only = [Depends(require_admin)]


class StructuredDataRequest(BaseModel):
    name: str
    category: str
    attributes: Dict[str, Any]
    tags: List[str]
    description: str


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=1000)
    k: int = Field(default=5, ge=1, le=20)
    documents: List[Dict[str, Any]] = Field(default_factory=list, max_length=MAX_DOCUMENTS)


class AnswerRequest(SearchRequest):
    model: Optional[str] = None


@router.post("/search")
async def search(request: SearchRequest):
    """BM25 search over built-in docs, server-ingested docs and the documents sent in the request."""
    return {"results": knowledge_base.search(request.query, request.k, extra=documents_from_payload(request.documents))}


@router.post("/answer")
async def answer(request: AnswerRequest):
    """Retrieve passages, then have the model answer with [n] citations."""
    return await rag_service.answer(request.query, k=request.k, documents=documents_from_payload(request.documents), model=request.model)


@router.get("/query")
async def query_rag(q: str = Query(min_length=1, max_length=1000), k: int = Query(4, ge=1, le=20)):
    return {"results": knowledge_base.search(q, k)}


@router.get("/documents")
async def list_documents():
    return {"documents": knowledge_base.list_documents()}


@router.post("/ingest/markdown", dependencies=admin_only)
async def ingest_markdown(text: str = Form(...), metadata_json: str = Form(None)):
    metadata = json.loads(metadata_json) if metadata_json else {}
    title = str(metadata.get("name") or metadata.get("title") or "Untitled note")
    num_splits = knowledge_base.add(Document(title=title, text=text, metadata=metadata))
    return {"status": "success", "num_splits": num_splits}


@router.post("/ingest/structured", dependencies=admin_only)
async def ingest_structured(request: StructuredDataRequest):
    data = request.model_dump()
    text = (
        f"# {data['name']}\n\nCategory: {data['category']}\nTags: {', '.join(data['tags'])}\n"
        f"Attributes: {json.dumps(data['attributes'], ensure_ascii=False)}\n\n{data['description']}"
    )
    return {"status": "success", "num_splits": knowledge_base.add(Document(title=data["name"], text=text))}


async def _image_document(file: UploadFile) -> Dict[str, Any]:
    prepared = await prepare_upload(file)
    analysis = await vision_service.caption(prepared)
    title = f"Image: {file.filename}"
    text = (
        f"# {title}\n\n{analysis['caption']}\n\n{analysis['description']}\n\n"
        f"Objects: {', '.join(analysis['objects'])}\nTags: {', '.join(analysis['tags'])}\n"
        f"Text in image: {analysis['text_in_image'] or 'none'}"
    )
    return {"analysis": analysis, "document": {"title": title, "text": text}}


@router.post("/describe-image")
async def describe_image(file: UploadFile = File(...)):
    """Describe an image as a knowledge document and return it; nothing is stored on the server."""
    return await _image_document(file)


@router.post("/ingest/vlm", dependencies=admin_only)
async def ingest_vlm(file: UploadFile = File(...)):
    """Describe an image and add the description to the shared server index (admin only)."""
    result = await _image_document(file)
    num_splits = knowledge_base.add(Document(title=result["document"]["title"], text=result["document"]["text"]))
    return {"status": "success", **result, "num_splits": num_splits}


@router.delete("/documents/{doc_id}", dependencies=admin_only)
async def delete_document(doc_id: str):
    if doc_id.startswith("builtin-"):
        raise HTTPException(status_code=400, detail="Built-in documents cannot be deleted")
    if not knowledge_base.remove(doc_id):
        raise HTTPException(status_code=404, detail="Document not found")
    return {"status": "deleted", "id": doc_id}
