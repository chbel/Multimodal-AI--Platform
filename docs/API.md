# VisionQuest API

Base path: `/api/v1`. Locally: `http://localhost:8000/api/v1`. On Vercel: `https://<your-project>.vercel.app/api/v1`.
Interactive Swagger docs are at `/api/v1/docs`, ReDoc at `/api/v1/redoc`, the OpenAPI schema at `/api/v1/openapi.json`.

All endpoints run in **mock-safe mode** by default (`USE_MOCK_MODE=true`): responses come from deterministic, lightweight logic (Pillow image statistics, keyword retrieval) so no GPU or model weights are needed.

## Health

| Method | Path | Returns |
| --- | --- | --- |
| GET | `/health/` | status, version, `mock_mode`, loaded models, CPU/memory telemetry |
| GET | `/health/detailed` | the above plus platform, Python version, configuration |
| GET | `/health/readiness`, `/health/liveness` | probe results |

## Vision

**`POST /caption/`**: multipart form with `file` (PNG/JPEG/WEBP/BMP). Optional query params `max_length`, `num_beams`, `temperature`.

```json
{ "caption": "Demo caption: PNG image, 640x400px, average color #92a584. ...",
  "objects": ["wide panel", "bright interface region", "metadata surface", "review target"],
  "dominant_colors": ["#f59e0b", "#38bdf8", "..."], "confidence": 0.74,
  "model_used": "demo:pillow-metadata", "processing_time_ms": 7.1 }
```

**`POST /vqa/`**: multipart form with `file`, `question`, optional `lang`. Color, size/resolution and safety questions get targeted answers.

```json
{ "answer": "Average color is #161e29 (demo heuristic).", "question": "What color is this image?",
  "reasoning": ["Detected color-related wording in the question.", "..."],
  "evidence": ["resolution=1440x1399", "avg_color=#161e29", "mode=mock-safe"], "latency_ms": 23.4 }
```

## Knowledge base (RAG)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/rag/ingest/markdown` | form `text`, optional `metadata_json` | `{ "status": "success", "num_splits": 1 }` |
| POST | `/rag/ingest/structured` | JSON `{name, category, attributes, tags, description}` | `num_splits` |
| POST | `/rag/ingest/vlm` | form `file` | analysis + `num_splits` |
| GET | `/rag/query?q=...&k=4` | none | `{ "results": [{ "source", "chunk", "score", "reason", "metadata" }] }` |

Notes ingested through any route are shared with the agent's retrieval tool.

## Agent

**`POST /agent/chat`**: form `prompt`. Runs `parse_intent → knowledge_retrieval → draft_response` and returns a timed trace:

```json
{ "content": "Based on reviewer-note: ...",
  "steps": [{ "tool": "knowledge_retrieval", "input": "...", "output": "Matched reviewer-note (score 0.95).", "ms": 2 }],
  "next_actions": ["inspect evidence", "open API inspector", "record branch note"] }
```

`POST /agent/execute` (JSON `{tool, data}`) runs one tool directly; `POST /agent/process-image` processes an uploaded image.

## Chat

`POST /chat/`: JSON `{ "messages": [{ "role": "user", "content": "..." }], "stream": false }`. `GET /chat/models` lists demo models.

## Adventure game

| Method | Path | Body |
| --- | --- | --- |
| POST | `/game/start` | `{ "scenario": "museum", "persona": { "name": "Ada" } }` |
| POST | `/game/act` | `{ "action": "scan glyph" }` |
| GET | `/game/state` | none |

Responses contain `narrative`, `choices`, `branch_id` and `game_state` (`inventory`, `stats.health`, `stats.mana`, `history`).

## History and models

- `GET /history/dag`: nodes/edges of the pipeline DAG (rendered with React Flow in the UI).
- `POST /history/saves`: save-slot stub.
- `GET /models/scan`, `/models/loaded`, `/models/memory`, `POST /models/load`, `POST /models/unload/{name}`.

## Errors

Errors use one shape: `{ "error": true, "message": "...", "status_code": 400, "path": "/api/v1/vqa/" }`.
