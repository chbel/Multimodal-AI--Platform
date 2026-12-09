from app.knowledge.index import Document, KnowledgeIndex, chunk_text, tokenize


def test_bm25_ranks_the_relevant_document_first():
    index = KnowledgeIndex([
        Document(title="cats", text="Cats are small felines that purr and chase mice."),
        Document(title="rockets", text="Rockets burn propellant to produce thrust and reach orbit."),
    ])
    results = index.search("how do rockets reach orbit", k=2)
    assert results[0]["source"] == "rockets" and results[0]["score"] == 1.0
    assert "orbit" in results[0]["matched_terms"]


def test_tokenize_and_chunking():
    assert tokenize("The Deploying of apps") == ["deploy", "app"]
    chunks = chunk_text("# Title\n\n" + ("word " * 400) + "\n\n## Next\n\nshort")
    assert len(chunks) >= 2 and all(len(c) <= 950 for c in chunks)


def test_search_includes_client_documents(client):
    docs = [{"id": "n1", "title": "Zephyr protocol", "text": "The zephyr calibration needs a humidity check first."}]
    results = client.post("/api/v1/rag/search", json={"query": "zephyr calibration", "documents": docs}).json()["results"]
    assert results[0]["source"] == "Zephyr protocol" and results[0]["origin"] == "user"


def test_builtin_docs_are_searchable(client):
    results = client.get("/api/v1/rag/query", params={"q": "vercel deploy"}).json()["results"]
    assert results and results[0]["origin"] == "built-in"


def test_answer_with_citations(client, fake_ai):
    fake_ai.queue("Run the humidity check first [1].")
    docs = [{"id": "n1", "title": "Zephyr protocol", "text": "The zephyr calibration needs a humidity check first."}]
    data = client.post("/api/v1/rag/answer", json={"query": "zephyr calibration steps", "documents": docs}).json()
    assert data["mode"] == "ai" and data["cited"] == [1]
    assert "Zephyr protocol" in fake_ai.calls[0]["messages"][0]["content"]


def test_answer_extractive_without_ai(client):
    docs = [{"id": "n1", "title": "Zephyr protocol", "text": "The zephyr calibration needs a humidity check first."}]
    data = client.post("/api/v1/rag/answer", json={"query": "zephyr calibration", "documents": docs}).json()
    assert data["mode"] == "extractive" and "[1]" in data["answer"]


def test_ingest_list_delete(client, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "ADMIN_TOKEN", "s3cret")
    admin = {"X-Admin-Token": "s3cret"}
    client.post("/api/v1/rag/ingest/markdown", data={"text": "Quokka facts.", "metadata_json": '{"name": "quokka"}'}, headers=admin)
    docs = client.get("/api/v1/rag/documents").json()["documents"]
    quokka = next(d for d in docs if d["title"] == "quokka")
    assert client.delete(f"/api/v1/rag/documents/{quokka['id']}", headers=admin).json()["status"] == "deleted"
    assert client.delete("/api/v1/rag/documents/builtin-README.md", headers=admin).status_code == 400


def test_extractive_answer_skips_tables_code_and_markup():
    from app.services.rag_service import _extractive

    passages = [
        {"chunk": "| Limit | Handling |\n| --- | --- |\n| Free models | Fallback |\n```bash\nhandling --rules\n```\n1. **Handling** rules live in [the guide](docs/x.md)."},
        {"chunk": "Room B-12 holds paper artifacts. Handlers must wear cotton gloves."},
    ]
    answer = _extractive("What are the handling rules?", passages)
    assert answer.splitlines()[0] == "- Handling rules live in the guide. [1]"
    assert "|" not in answer and "`" not in answer and "**" not in answer
