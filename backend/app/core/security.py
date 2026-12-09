"""Request guards: an admin token for the shared server index, and a per-visitor rate limit."""
from __future__ import annotations

import secrets
import time
from collections import defaultdict, deque
from typing import Deque, Dict, Optional

from fastapi import Header, HTTPException, Request

from app.core.config import settings


def require_admin(x_admin_token: Optional[str] = Header(default=None)) -> None:
    """Guard for endpoints that change the knowledge index every visitor shares."""
    if not settings.ADMIN_TOKEN:
        raise HTTPException(status_code=403, detail="Adding to the shared server index is turned off. Documents you add stay in your browser.")
    if not x_admin_token or not secrets.compare_digest(x_admin_token, settings.ADMIN_TOKEN):
        raise HTTPException(status_code=401, detail="A valid X-Admin-Token header is required.")


def client_ip(request: Request) -> str:
    # Vercel and most proxies put the visitor first in X-Forwarded-For.
    forwarded = request.headers.get("x-forwarded-for", "")
    return forwarded.split(",")[0].strip() or (request.client.host if request.client else "unknown")


class RateLimiter:
    """Sliding one-minute window per key, kept in memory (per server instance)."""

    def __init__(self) -> None:
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def retry_after(self, key: str, limit: int, now: Optional[float] = None) -> int:
        """Record a hit; return 0 if allowed, otherwise the seconds until the next slot frees up."""
        now = time.monotonic() if now is None else now
        hits = self._hits[key]
        while hits and now - hits[0] >= 60:
            hits.popleft()
        if len(hits) >= limit:
            return max(1, int(60 - (now - hits[0])) + 1)
        hits.append(now)
        if len(self._hits) > 10_000:  # forget idle visitors so memory stays bounded
            for idle in [k for k, v in self._hits.items() if not v or now - v[-1] >= 60]:
                del self._hits[idle]
        return 0

    def reset(self) -> None:
        self._hits.clear()


rate_limiter = RateLimiter()
