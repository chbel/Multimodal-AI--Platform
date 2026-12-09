# Deployment

## Vercel

The repository is one Vercel project: the React console is a static build, and the FastAPI backend runs as a Python serverless function on the same domain (no CORS setup).

| File | Purpose |
| --- | --- |
| `vercel.json` | builds `frontend/react_app`, routes `/api/*` to the Python function (60 s limit), SPA fallback |
| `api/index.py` | imports the FastAPI app from `backend/app` |
| `requirements.txt` | Python dependencies for the function |
| `.vercelignore` | keeps virtualenvs, `node_modules` and large media out of the upload |

Steps:

1. Push the repository to GitHub.
2. On vercel.com: **Add New → Project** → import the repository. Keep **Root Directory** `/` and preset **Other**.
3. **Settings → Environment Variables**: add `OPENROUTER_API_KEY` (free key from https://openrouter.ai/keys) for Production and Preview.
4. **Deploy**. If you add the key after the first deploy, redeploy (Deployments → ⋯ → Redeploy) so the function picks it up.

Check after deploying:

- `https://<project>.vercel.app/` shows **AI connected** at the bottom of the sidebar.
- `https://<project>.vercel.app/api/v1/health/` returns `"configured": true` under `ai`.
- `https://<project>.vercel.app/api/v1/docs` opens Swagger.

### Optional environment variables

| Variable | Default | Use |
| --- | --- | --- |
| `OPENROUTER_VISION_MODELS` | Gemma 4 31B, Nemotron 3.5 VL, Gemma 4 26B | preferred vision models, comma separated |
| `OPENROUTER_TEXT_MODELS` | Gemma 4 31B, Nemotron 3 Ultra, ERNIE 5.5 Flash | preferred text models |
| `AI_TIMEOUT_SECONDS` | `40` | per-model request timeout |
| `OPENROUTER_EXCLUDED_MODELS` | `scaledown/toolcall:free` | free models to never call (e.g. ones that only accept tool calls) |
| `APP_URL` | empty | your site URL, sent to OpenRouter as the referer |
| `RATE_LIMIT_PER_MINUTE` | `20` | AI requests per visitor (IP) per minute; `0` turns it off |
| `ADMIN_TOKEN` | empty | enables `/rag/ingest/*` and `DELETE /rag/documents/{id}` for requests with a matching `X-Admin-Token` header; empty keeps them off |
| `EXTRA_ALLOWED_ORIGINS` | empty | extra CORS origins if another site calls the API |
| `VITE_API_BASE` | `/api/v1` | build-time override if the API lives elsewhere |

### Limits

- **Free model quotas.** OpenRouter limits free usage (requests per minute and per day; buying a few credits raises the daily limit). When every model in the chain is busy, endpoints answer with the rule-based fallback and say so.
- **Stateless functions.** The library, chats and game state live in the browser and are sent with each request. Documents ingested through `/rag/ingest/*` (admin only) only live in that function instance.
- **60 s per request.** The agent stops at 50 s and returns its best answer.
- **No paid models.** The backend only calls models whose id ends in `:free`, and a model picked in the UI must be in OpenRouter's live free list, so the key can never be billed through this app.
- **Rate limit.** Each visitor gets `RATE_LIMIT_PER_MINUTE` AI requests per minute. The counter lives in each function instance, so for a hard limit also add a rule under Vercel → Firewall → Rate limiting (for example 30 requests per minute per IP on `/api/v1/*`).
- **Images.** Uploads are capped at 8 MB and 40 megapixels; the web app reduces photos to 1600 px before sending them.

## Docker (backend + Gradio UI)

```bash
docker compose -f docker/docker-compose.yml up --build
```

Backend on `:8000` (reads `backend/.env`), Gradio UI on `:7860`.

## Local production preview

```bash
cd backend && python -m uvicorn app.main:app --port 8000
cd frontend/react_app && npm run build && npm run preview   # http://localhost:4173
```
