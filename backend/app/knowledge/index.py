"""BM25 knowledge index.

Built-in documents (the project's README and docs) are always indexed. User documents can be
ingested into the server process, or sent with each request by the client. The browser keeps the
user's library in localStorage, which makes the knowledge base survive stateless serverless instances.
"""
from __future__ import annotations

import math
import re
import uuid
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Iterable, List, Optional

REPO_ROOT = Path(__file__).resolve().parents[3]
BUILTIN_FILES = ["README.md", "docs/API.md", "docs/DEPLOYMENT.md"]
CHUNK_CHARS = 900
CHUNK_OVERLAP = 150

STOPWORDS = set(
    """a an and are as at be but by for from has have how i if in into is it its of on or our so that the their
    then there these this to was were what when where which who why will with you your can do does did not no""".split()
)


def tokenize(text: str) -> List[str]:
    tokens = []
    for word in re.findall(r"[a-z0-9][a-z0-9_\-]*", text.lower()):
        if word in STOPWORDS or len(word) < 2:
            continue
        for suffix in ("ing", "ies", "es", "ed", "s"):
            if len(word) - len(suffix) >= 3 and word.endswith(suffix):
                word = word[: -len(suffix)] + ("y" if suffix == "ies" else "")
                break
        tokens.append(word)
    return tokens


def chunk_text(text: str) -> List[str]:
    """Split on markdown headings / blank lines, then pack into ~CHUNK_CHARS windows with overlap."""
    blocks = [b.strip() for b in re.split(r"\n(?=#{1,4}\s)|\n\s*\n", text) if b.strip()]
    chunks: List[str] = []
    current = ""
    for block in blocks:
        if block.startswith("```mermaid"):
            continue  # diagrams are noise for retrieval
        if len(current) + len(block) + 2 <= CHUNK_CHARS:
            current = f"{current}\n\n{block}" if current else block
            continue
        if current:
            chunks.append(current)
        while len(block) > CHUNK_CHARS:
            cut = block.rfind(" ", 0, CHUNK_CHARS)
            cut = cut if cut > CHUNK_CHARS // 2 else CHUNK_CHARS
            chunks.append(block[:cut])
            restart = block.find(" ", max(0, cut - CHUNK_OVERLAP))
            block = block[(restart + 1) if 0 <= restart < cut else cut :]
        if chunks and len(block) < CHUNK_CHARS // 3:
            tail = chunks[-1][-CHUNK_OVERLAP:]
            current = tail[tail.find(" ") + 1 :] + "\n\n" + block
        else:
            current = block
    if current:
        chunks.append(current)
    return chunks or ([text.strip()] if text.strip() else [])


@dataclass
class Document:
    title: str
    text: str
    source: str = "user"
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    metadata: Dict[str, object] = field(default_factory=dict)


@dataclass
class Chunk:
    doc: Document
    index: int
    text: str
    tokens: List[str]
    counts: Counter


class KnowledgeIndex:
    k1 = 1.5
    b = 0.75

    def __init__(self, documents: Iterable[Document] = ()):
        self.documents: Dict[str, Document] = {}
        self.chunks: List[Chunk] = []
        for document in documents:
            self.add(document)

    def add(self, document: Document) -> int:
        self.documents[document.id] = document
        pieces = chunk_text(document.text)
        for index, piece in enumerate(pieces):
            tokens = tokenize(f"{document.title} {piece}")
            self.chunks.append(Chunk(document, index, piece, tokens, Counter(tokens)))
        return len(pieces)

    def remove(self, doc_id: str) -> bool:
        if doc_id not in self.documents:
            return False
        del self.documents[doc_id]
        self.chunks = [c for c in self.chunks if c.doc.id != doc_id]
        return True

    def search(self, query: str, k: int = 5, extra: Iterable[Document] = ()) -> List[dict]:
        chunks = list(self.chunks)
        extra_index = KnowledgeIndex(extra)
        chunks += extra_index.chunks
        terms = list(dict.fromkeys(tokenize(query)))
        if not chunks or not terms:
            return []

        n = len(chunks)
        avg_len = sum(len(c.tokens) for c in chunks) / n or 1
        doc_freq = {t: sum(1 for c in chunks if t in c.counts) for t in terms}
        scored = []
        for chunk in chunks:
            score = 0.0
            matched = []
            length = len(chunk.tokens) or 1
            for term in terms:
                tf = chunk.counts.get(term, 0)
                if not tf:
                    continue
                matched.append(term)
                idf = math.log(1 + (n - doc_freq[term] + 0.5) / (doc_freq[term] + 0.5))
                score += idf * tf * (self.k1 + 1) / (tf + self.k1 * (1 - self.b + self.b * length / avg_len))
            if score > 0:
                scored.append((score, matched, chunk))

        scored.sort(key=lambda item: item[0], reverse=True)
        top = scored[: max(1, k)]
        best = top[0][0] if top else 1.0
        return [
            {
                "doc_id": chunk.doc.id,
                "source": chunk.doc.title,
                "origin": chunk.doc.source,
                "chunk_index": chunk.index,
                "chunk": chunk.text,
                "content": chunk.text,
                "score": round(score / best, 3),
                "bm25": round(score, 3),
                "matched_terms": matched,
                "reason": f"BM25 match on: {', '.join(matched)}",
                "metadata": chunk.doc.metadata,
            }
            for score, matched, chunk in top
        ]

    def list_documents(self) -> List[dict]:
        counts = Counter(c.doc.id for c in self.chunks)
        return [
            {"id": d.id, "title": d.title, "source": d.source, "chunks": counts[d.id], "chars": len(d.text)}
            for d in self.documents.values()
        ]


def _builtin_documents() -> List[Document]:
    docs = []
    for relative in BUILTIN_FILES:
        path = REPO_ROOT / relative
        if path.is_file():
            docs.append(Document(title=relative, text=path.read_text(encoding="utf-8"), source="built-in", id=f"builtin-{relative}"))
    if not docs:
        docs.append(
            Document(
                title="VisionQuest overview",
                source="built-in",
                id="builtin-overview",
                text=(
                    "VisionQuest is a multimodal AI platform: image captioning, visual question answering, chat, "
                    "retrieval-augmented generation over a BM25 knowledge index, a tool-using agent, and an AI-narrated "
                    "text adventure, all behind one FastAPI API. Real answers come from OpenRouter free models; "
                    "without an API key it falls back to rule-based answers."
                ),
            )
        )
    return docs


MAX_PAYLOAD_CHARS = 1_000_000  # across all documents in one request


def documents_from_payload(items: Optional[List[dict]]) -> List[Document]:
    docs, budget = [], MAX_PAYLOAD_CHARS
    for item in items or []:
        text = str(item.get("text") or "").strip()[: min(200_000, budget)]
        if text:
            docs.append(Document(title=str(item.get("title") or "Untitled note")[:200], text=text, source="user", id=str(item.get("id") or uuid.uuid4().hex[:12])))
            budget -= len(text)
        if budget <= 0:
            break
    return docs


knowledge_base = KnowledgeIndex(_builtin_documents())
