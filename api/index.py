"""Vercel serverless entry point: serves the FastAPI backend under /api/*.

Set OPENROUTER_API_KEY in the Vercel project's Environment Variables to enable real AI answers.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backend"))

os.environ.setdefault("ENV", "production")
os.environ.setdefault("DEBUG", "false")

from app.main import app  # noqa: E402,F401
