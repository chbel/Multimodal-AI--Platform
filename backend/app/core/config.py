import os
from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import field_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_NAME: str = "VisionQuest"
    APP_VERSION: str = "1.0.0"
    ENV: str = "development"
    DEBUG: bool = False

    API_PREFIX: str = "/api/v1"
    API_HOST: str = "0.0.0.0"
    API_PORT: int = 8000
    FRONTEND_PORT: int = 3000

    # --- Real AI via OpenRouter (free models). Without a key the API falls back to rule-based answers. ---
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_BASE_URL: str = "https://openrouter.ai/api/v1"
    # Comma-separated preference order; live free models are appended automatically as fallbacks.
    OPENROUTER_VISION_MODELS: str = "google/gemma-4-31b-it:free,nvidia/nemotron-3.5-super-vl:free,google/gemma-4-26b-a4b-it:free"
    OPENROUTER_TEXT_MODELS: str = (
        "google/gemma-4-31b-it:free,nvidia/nemotron-3-ultra-550b-a55b:free,"
        "baidu/ernie-5.5-flash-preview:free,nvidia/nemotron-3.5-super-vl:free"
    )
    # Free models that are listed but cannot answer a plain chat request (e.g. tool-call-only models).
    OPENROUTER_EXCLUDED_MODELS: str = "scaledown/toolcall:free"
    AI_TIMEOUT_SECONDS: float = 40.0
    APP_URL: str = ""  # sent to OpenRouter as HTTP-Referer (optional)

    # --- Abuse protection ---
    # Writing to the shared server-side knowledge index needs this token in the X-Admin-Token header.
    # Left empty, those endpoints are switched off (visitors' documents stay in their browser).
    ADMIN_TOKEN: str = ""
    # AI requests per visitor (IP) per minute; 0 turns the limit off. Per server instance, so on Vercel
    # also add a Firewall rate-limit rule for a hard guarantee.
    RATE_LIMIT_PER_MINUTE: int = 20

    @property
    def ai_enabled(self) -> bool:
        return bool(self.OPENROUTER_API_KEY.strip())

    @property
    def ALLOWED_ORIGINS(self) -> List[str]:
        return [
            f"http://localhost:{self.FRONTEND_PORT}",
            f"http://127.0.0.1:{self.FRONTEND_PORT}",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
            *[o.strip() for o in os.getenv("EXTRA_ALLOWED_ORIGINS", "").split(",") if o.strip()],
        ]

    @field_validator("ENV")
    @classmethod
    def validate_env(cls, value: str) -> str:
        if value not in {"development", "testing", "production"}:
            raise ValueError("ENV must be development, testing, or production")
        return value

    model_config = {
        # .env in the project root or in backend/ (later files override earlier ones)
        "env_file": (str(Path(__file__).resolve().parents[3] / ".env"), str(Path(__file__).resolve().parents[2] / ".env")),
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }


@lru_cache()
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
