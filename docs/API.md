# VisionQuest API

Base path `/api/v1`: `http://localhost:8000/api/v1` locally, `https://<project>.vercel.app/api/v1` on Vercel.
Interactive docs: `/api/v1/docs` (Swagger), `/api/v1/redoc`, schema at `/api/v1/openapi.json`.

Every AI endpoint returns `mode` (`ai`, or `rules` / `extractive` when no model was reachable), the model that answered (`model_used`), timing, and `attempts` (each model tried, with HTTP status and error). Errors always look like:

```json
{ "error": true, "message": "Invalid image file", "status_code": 400, "path": "/api/v1/vqa/" }
```

AI requests (POST to `/caption`, `/vqa`, `/chat`, `/rag/answer`, `/rag/describe-image`, `/agent`, `/game`) are limited per visitor (`RATE_LIMIT_PER_MINUTE`, default 20). Over the limit the API answers 429 with a `Retry-After` header. A `model` parameter is used only if it is one of OpenRouter's free models right now; otherwise the automatic chain is used.

## System

| Method | Path | Returns |
| --- | --- | --- |
| GET | `/health/` | status, version, runtime (`local`/`vercel`), AI status and fallback chains, knowledge index size, CPU/memory |
| GET | `/health/detailed`, `/health/readiness`, `/health/liveness` | extended status / probes |
| GET | `/models/ai?refresh=true` | free OpenRouter models right now (`id, name, context_length, vision, tools, json_mode`) and the chains in use |

## Vision

**`POST /caption/`** multipart: `file` (image ≤ 8 MB), optional `model` form field, optional `max_length` query (words in the caption).

```json
{
  "caption": "A yellow warning sign reading 'Restricted Archive' on a dark wall.",
  "description": "…3-5 sentences…",
  "objects": ["warning sign", "exclamation triangle"],
  "detections": [{ "name": "warning sign", "confidence": 0.97, "location": "center" }],
  "tags": ["warning", "safety", "signage"],
  "scene_type": "document",
  "text_in_image": "RESTRICTED ARCHIVE\nHumidity check required…",
  "suggested_questions": ["What is the maximum humidity allowed?"],
  "is_safe": true,
  "image": { "width": 900, "height": 600, "format": "JPEG", "average_color": "#8f7c25", "dominant_colors": ["#facc15", "…"] },
  "mode": "ai", "model_used": "google/gemma-4-31b-it:free", "processing_time_ms": 6400
}
```

**`POST /vqa/`** multipart: `file`, `question`, optional `history_json` (`[{"role":"user|assistant","content":"…"}]`) for follow-up questions, optional `model`.
Returns `answer` (markdown), `reasoning[]`, `evidence[]`, `confidence`.

## Chat

**`POST /chat/`** JSON:

```json
{ "messages": [{ "role": "user", "content": "How do I deploy?" }],
  "use_knowledge": true, "documents": [{ "id": "n1", "title": "My note", "text": "…" }],
  "system_prompt": null, "model": null, "temperature": 0.6, "max_tokens": 900 }
```

Returns `message`, `sources` (retrieved passages when `use_knowledge` is on), `mode`, `model_used`, `processing_time_ms`.

## Knowledge base (RAG)

Built-in documents (README, API and deployment docs) are always indexed. User documents can be sent with each request in `documents` (the web UI does this from the browser library) or, with the admin token, ingested into the running server process.

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/rag/search` | `{query, k, documents}` | `results[]`: `source, origin, chunk, score (0-1), bm25, matched_terms` |
| POST | `/rag/answer` | `{query, k, documents, model}` | `answer` with `[n]` citations, `sources[]`, `cited[]` |
| GET | `/rag/query?q=&k=` | none | search over built-in + ingested docs |
| GET | `/rag/documents` | none | documents in the server index |
| POST | `/rag/describe-image` | form `file` | vision analysis + a document describing the image (not stored) |
| POST | `/rag/ingest/markdown` | form `text`, `metadata_json` (admin) | `num_splits` |
| POST | `/rag/ingest/structured` | `{name, category, attributes, tags, description}` (admin) | `num_splits` |
| POST | `/rag/ingest/vlm` | form `file` (admin) | vision analysis + the generated document, added to the index |
| DELETE | `/rag/documents/{id}` | none (admin) | removes an ingested document |

Admin endpoints need the `X-Admin-Token` header to match the server's `ADMIN_TOKEN`. When `ADMIN_TOKEN` is not set they answer 403. Up to 200 documents (1,000,000 characters in total) can be sent with one request.

## Agent

**`POST /agent/run`** JSON `{ "task": "…", "documents": [], "image_data_url": "data:image/jpeg;base64,…", "model": null }`

The model works in a loop, replying with `{"thought", "action", "input"}` or `{"thought", "final_answer"}`. Tools: `search_knowledge`, `analyze_image`, `calculate` (safe arithmetic), `save_note`. Limits: 6 tool calls, 50 s.

```json
{ "final_answer": "…markdown…",
  "steps": [{ "tool": "search_knowledge", "thought": "…", "input": "{\"query\": \"vercel\"}", "output": "…", "ms": 2100, "model": "…" }],
  "tools_used": ["search_knowledge"], "notes_created": [{ "title": "…", "text": "…" }],
  "models_used": ["google/gemma-4-31b-it:free"], "mode": "ai", "duration_ms": 8300 }
```

`POST /agent/chat` (form `prompt`) is a shortcut.

## Adventure

| Method | Path | Body |
| --- | --- | --- |
| GET | `/game/settings` | none: built-in worlds |
| POST | `/game/start` | `{ "scenario": "fantasy" or a free-text world, "persona": { "name": "Ada", "role": "knight" } }` |
| POST | `/game/act` | `{ "action": "open the door", "state": <game_state from the last response> }` |

Each response has `narrative`, `choices`, `game_state` (`stats.health/mana/gold`, `inventory`, `location`, `status`, `history`, `timeline` for the story map). The server is stateless: send `state` back with every action.

## History

`GET /history/dag`: nodes and edges of the multimodal pipeline (vision → knowledge → agent → state).
