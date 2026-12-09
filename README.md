# VisionQuest

VisionQuest is a multimodal AI platform. You can understand images, chat with an assistant grounded in your own documents, run a tool-using agent, chain everything into a pipeline, and play an adventure run by an AI game master. It is a React + TypeScript console on top of a FastAPI backend, and it deploys to **Vercel** as a single project.

Real answers come from **OpenRouter free models** (vision + text). The backend reads OpenRouter's live list of free models and automatically falls back to the next model when one is rate-limited or retired. Without an API key every feature still works with clearly labelled rule-based answers.

| | |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, React Flow, react-markdown |
| Backend | FastAPI, Pydantic v2, httpx, Pillow |
| AI | OpenRouter free models (Gemma 4, Nemotron VL, …) with automatic fallback |
| Retrieval | BM25 index over the project docs + your own documents |
| Hosting | Vercel: static build + Python serverless function (`api/index.py`) |
| Tests | 44 backend tests (pytest) with a scripted fake model, no network needed |

## Features

| View | What it does |
| --- | --- |
| **Vision** | Drop, paste or pick an image. Get a caption, a description, detected objects with confidence and location, tags, the text in the image (OCR), safety notes and dominant colors. Then have a **multi-turn conversation** about the image. |
| **Chat** | Saved conversations with personas (assistant, engineer, teacher, critic). With *Use knowledge* on, answers are grounded in the knowledge base and list numbered sources. |
| **Knowledge** | Add notes, import `.md/.txt/.csv/.json` files, or turn an image into a document with the vision model. Ask questions and get **cited answers** with the retrieved passages, match scores and highlighted words. |
| **Agent** | A ReAct agent that plans, calls tools (`search_knowledge`, `analyze_image`, `calculate`, `save_note`), reads the results and iterates. Every step is shown with its thought, input, output, model and timing. |
| **Pipeline** | One image and one goal go through four steps (vision analysis, visual answer, knowledge retrieval, agent report), with live progress per step. |
| **Adventure** | Create a character, pick or describe a world, and play with choices or free text. Health, mana, gold and inventory change with your actions, and a story map (React Flow) grows with every beat. |
| **Requests** | Every request and response the UI makes, with per-endpoint latency and error statistics. |
| **Settings** | Backend health, AI status, a live table of free OpenRouter models, model selection (auto or a specific model), and a reset for local data. |

Your library, chats, agent runs and saved game are kept in the browser (localStorage) and sent with each request. The backend stays stateless, so nothing is lost when Vercel starts a fresh serverless instance.

## Screenshots

![VisionQuest Vision page](docs/demo/cover.png)

All screenshots are in [`docs/demo/screenshots/`](docs/demo/screenshots/): `01-vision-studio.png`, `02-chat.png`, `03-knowledge-base.png`, `04-agent.png`, `05-pipeline.png`, `06-adventure.png`, `07-api-inspector.png`, `08-system.png`. A video walkthrough is at `docs/demo/demo/demo-tour.webm`. Regenerate them all with `npm run capture:demo` in `frontend/react_app`.

## Architecture

```mermaid
graph LR
    UI[React console] -->|/api/v1| API[FastAPI]
    API --> VIS[Vision service]
    API --> CHAT[Chat service]
    API --> RAG[RAG service]
    API --> AGENT[Agent loop]
    API --> GAME[Game master]
    RAG --> KB[(BM25 index: docs + your library)]
    AGENT --> KB
    AGENT --> VIS
    VIS --> OR[OpenRouter free models]
    CHAT --> OR
    RAG --> OR
    AGENT --> OR
    GAME --> OR
    OR -.->|no key / all busy| RULES[Rule-based fallback]
```

How one AI call works (`backend/app/ai/`):

1. `catalog.py` fetches `openrouter.ai/api/v1/models`, keeps the `:free` models and caches them for an hour.
2. It builds a chain: your selected model, then the configured preferences, then any other live free model with the needed capability (vision or text).
3. `client.py` tries each model in turn. A 429 / 5xx / timeout moves on to the next one, and every attempt is reported back to the UI.
4. `jsonutil.py` extracts JSON from the reply (code fences, extra prose, trailing commas), so structured output works even on models without JSON mode.

## Run locally

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt
cd frontend/react_app && npm ci && cd ../..
```

Enable real AI (free):

1. Create a key at https://openrouter.ai/keys
2. Create `.env` in the project root (or `backend/.env`) with `OPENROUTER_API_KEY=sk-or-...` (see `backend/.env.example`). Both are git-ignored.

Start the backend (terminal 1) and the frontend (terminal 2):

```bash
cd backend && python -m uvicorn app.main:app --reload --port 8000
cd frontend/react_app && npm run dev        # http://localhost:3000
```

The bottom of the sidebar shows **AI connected** when the key works, or **No AI key: basic answers** without it. API docs are at http://localhost:8000/api/v1/docs.

To preview the production build: `npm run build && npm run preview` in `frontend/react_app` (http://localhost:4173, `/api` proxied to :8000).

## Test

```bash
cd backend && python -m pytest tests -q                 # 44 tests, no network or key needed
cd frontend/react_app && npm run typecheck && npm run build
npm run capture:demo                                    # regenerate docs/demo screenshots + video
```

The tests replace the model with a scripted fake. They cover JSON parsing, fallback between models on rate limits, the agent's tool loop, stateless game turns and clamping, BM25 ranking, cited answers, every rule-based fallback, and the abuse protections (free models only, admin-only server index, rate limit, image size limit).

## Deploy to Vercel

1. Import the GitHub repository in Vercel (**Add New → Project**). Keep the root directory as `/`; everything else comes from `vercel.json`.
2. In **Settings → Environment Variables** add `OPENROUTER_API_KEY`.
3. Deploy. Every push to `main` redeploys.

Details, limits and checks: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Endpoint reference: [docs/API.md](docs/API.md).

## Project layout

```
api/index.py                 Vercel Python function (wraps the FastAPI app)
backend/app/ai/              OpenRouter client, live model catalog, JSON extraction
backend/app/knowledge/       BM25 index, chunking, built-in docs
backend/app/services/        vision, chat, rag, agent, game
backend/app/api/v1/          HTTP routes
backend/tests/               pytest suite with a fake model
frontend/react_app/src/      React console (views/, components/, lib/)
frontend/gradio_app/         optional Gradio UI (caption + VQA)
frontend/pyqt_app/           optional desktop client
```

## Limits

| Limit | Handling |
| --- | --- |
| Free models are rate-limited and can be slow (5–30 s) | Automatic fallback across models; the UI shows progress and which model answered |
| Free models change over time | The catalog is read live from OpenRouter; nothing is hard-wired |
| Vercel functions are stateless and time-limited (60 s) | Client-side persistence; the agent has a 50 s budget and returns its best answer |
| Uploads are limited to 4.5 MB on Vercel | Images are resized to 1600 px JPEG in the browser before upload |
