# VisionQuest developer commands

.PHONY: install backend frontend dev test typecheck build capture clean gradio pyqt docker-build docker-up docker-down

install:
	pip install -r backend/requirements.txt
	cd frontend/react_app && npm ci

# FastAPI backend on http://localhost:8000 (docs at /api/v1/docs). Put OPENROUTER_API_KEY in backend/.env for real AI.
backend:
	cd backend && python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# React console on http://localhost:3000 (proxies /api to the backend)
frontend:
	cd frontend/react_app && npm run dev

test:
	cd backend && python -m pytest tests -q

typecheck:
	cd frontend/react_app && npm run typecheck

build:
	cd frontend/react_app && npm run build

# Regenerate docs/demo screenshots + video (starts backend and frontend itself)
capture:
	cd frontend/react_app && npm run capture:demo

gradio:
	cd frontend/gradio_app && python app.py

pyqt:
	cd frontend/pyqt_app && python app.py

clean:
	find . -type d -name "__pycache__" -prune -exec rm -rf {} +
	find . -type d -name ".pytest_cache" -prune -exec rm -rf {} +
	rm -rf frontend/react_app/dist

docker-build:
	docker compose -f docker/docker-compose.yml build

docker-up:
	docker compose -f docker/docker-compose.yml up -d

docker-down:
	docker compose -f docker/docker-compose.yml down
