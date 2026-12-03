# Deployment

## Vercel (recommended)

The repository is a single Vercel project: the React console is a static build and the FastAPI backend is a Python serverless function on the same domain.

| File | Purpose |
| --- | --- |
| `vercel.json` | install/build commands for `frontend/react_app`, output directory, `/api/*` → Python function rewrite, SPA fallback |
| `api/index.py` | imports the FastAPI app from `backend/app` (mock-safe mode, production settings) |
| `requirements.txt` | Python runtime dependencies installed by Vercel for the function |
| `.vercelignore` | keeps virtualenvs, node_modules and large media out of the upload |

Steps:

1. Push the repository to GitHub.
2. On vercel.com choose **Add New → Project** and import the repository.
3. Leave **Root Directory** as `/` and the framework preset as **Other** (settings come from `vercel.json`).
4. Click **Deploy**. No environment variables are required.

Check after deploying:

- `https://<project>.vercel.app/` shows the console with **Live API · mock-safe models** in the sidebar.
- `https://<project>.vercel.app/api/v1/health/` returns JSON with `"status": "healthy"`.
- `https://<project>.vercel.app/api/v1/docs` opens Swagger.

Every push to `main` triggers a production deployment; pull requests get preview URLs.

### Limits to know

- Serverless instances are stateless: knowledge-base notes and adventure progress live in memory and can reset when a new instance starts.
- The function runs CPU-only and in mock-safe mode. Real BLIP/LLaVA/Qwen inference needs a GPU host (see Docker below).

### Optional environment variables

| Variable | Default | Use |
| --- | --- | --- |
| `USE_MOCK_MODE` | `true` | keep `true` on Vercel |
| `EXTRA_ALLOWED_ORIGINS` | empty | extra CORS origins if another site calls this API |
| `VITE_API_BASE` | `/api/v1` | build-time override if the API lives on another domain |

## Docker (self-hosted backend + Gradio UI)

```bash
docker compose -f docker/docker-compose.yml up --build
```

Backend on `:8000`, Gradio UI on `:7860`. Set `USE_MOCK_MODE=false` and install `torch`/`transformers` in the backend image to load real models.

## Local production preview

```bash
cd backend && USE_MOCK_MODE=true python -m uvicorn app.main:app --port 8000
cd frontend/react_app && npm run build && npm run preview   # http://localhost:4173
```
