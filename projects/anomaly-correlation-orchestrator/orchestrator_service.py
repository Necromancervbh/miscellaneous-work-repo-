import os
import time
import asyncio
from typing import Callable, Awaitable, Optional, Dict, Any, List

import httpx
from fastapi import FastAPI, Request, HTTPException, Depends, status
from fastapi.responses import JSONResponse, Response
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, BaseSettings, ValidationError, Field
from jose import JWTError, jwt
from cachetools import LRUCache

# ------------------------------- Configuration -------------------------------

class Settings(BaseSettings):
    # JWT configuration
    jwt_secret_key: str = Field(..., env="JWT_SECRET_KEY")
    jwt_algorithm: str = Field("HS256", env="JWT_ALGORITHM")
    jwt_audience: Optional[str] = Field(None, env="JWT_AUDIENCE")

    # Rate limiting configuration
    rate_limit_requests: int = Field(60, env="RATE_LIMIT_REQUESTS")  # requests
    rate_limit_period: int = Field(60, env="RATE_LIMIT_PERIOD")    # seconds

    # Downstream services URLs
    knowledge_graph_url: str = Field(..., env="KNOWLEDGE_GRAPH_URL")
    root_cause_url: str = Field(..., env="ROOT_CAUSE_URL")
    explainability_url: str = Field(..., env="EXPLAINABILITY_URL")
    dashboard_url: str = Field(..., env="DASHBOARD_URL")
    alert_url: str = Field(..., env="ALERT_URL")

    class Config:
        env_file = ".env"
        case_sensitive = False

settings = Settings()

# ------------------------------- JWT Authentication -------------------------------

security = HTTPBearer(auto_error=False)

async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)
) -> Dict[str, Any]:
    """
    Validates JWT token from Authorization header.
    Returns the decoded payload if valid.
    Raises HTTPException(401) if invalid.
    """
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header",
        )
    token = credentials.credentials
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            audience=settings.jwt_audience,
        )
        # Basic validation: ensure token has 'sub' claim
        if "sub" not in payload:
            raise JWTError("Token missing 'sub' claim")
        return payload
    except JWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid token: {str(exc)}",
        ) from exc

# ------------------------------- Rate Limiter -------------------------------

class RateLimiter:
    """
    Simple in‑memory sliding window rate limiter.
    For each client identifier, keep timestamps of recent requests.
    Allow up to `max_requests` per `period` seconds.
    """

    def __init__(self, max_requests: int, period: int):
        self.max_requests = max_requests
        self.period = period
        self._clients: Dict[str, List[float]] = {}
        self._lock = asyncio.Lock()

    async def is_allowed(self, client_id: str) -> bool:
        now = time.time()
        async with self._lock:
            timestamps = self._clients.get(client_id, [])
            # Remove timestamps older than the period
            timestamps = [ts for ts in timestamps if now - ts < self.period]
            if len(timestamps) >= self.max_requests:
                # Too many requests
                self._clients[client_id] = timestamps
                return False
            timestamps.append(now)
            self._clients[client_id] = timestamps
            return True

rate_limiter = RateLimiter(
    max_requests=settings.rate_limit_requests,
    period=settings.rate_limit_period,
)

async def rate_limit_dependency(user: Dict[str, Any] = Depends(get_current_user)):
    client_id = str(user.get("sub"))
    allowed = await rate_limiter.is_allowed(client_id)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded",
        )
    return user

# ------------------------------- LRU Cache for Graph Queries -------------------------------

# Cache key is the full GET URL (including query string)
GRAPH_CACHE_MAXSIZE = 1024
graph_cache = LRUCache(maxsize=GRAPH_CACHE_MAXSIZE)
graph_cache_lock = asyncio.Lock()

async def get_cached_graph_response(url: str) -> Optional[httpx.Response]:
    async with graph_cache_lock:
        cached = graph_cache.get(url)
        if cached:
            # Return a new Response object to avoid mutation side‑effects
            return httpx.Response(
                status_code=cached["status_code"],
                headers=cached["headers"],
                content=cached["content"],
                request=cached["request"],
            )
        return None

async def set_cached_graph_response(url: str, response: httpx.Response):
    async with graph_cache_lock:
        # Store minimal data needed to reconstruct a Response
        graph_cache[url] = {
            "status_code": response.status_code,
            "headers": dict(response.headers),
            "content": response.content,
            "request": response.request,
        }

# ------------------------------- HTTP Client -------------------------------

async_client = httpx.AsyncClient(timeout=30.0)

# ------------------------------- Helper Functions -------------------------------

async def forward(
    service_base_url: str,
    path: str,
    method: str,
    request: Request,
    user: Dict[str, Any],
) -> Response:
    """
    Forward the incoming request to the downstream service.
    Preserves query parameters, headers (except host), and body.
    """
    url = httpx.URL(service_base_url).join(path)
    # Preserve query string
    if request.url.query:
        url = url.copy_with(query=request.url.query)

    # Build headers: forward most headers, but replace Authorization with the original JWT
    headers = dict(request.headers)
    # Ensure downstream sees the original token (could be needed for downstream auth)
    headers["Authorization"] = f"Bearer {request.headers.get('authorization', '').split(' ')[1] or ''}"
    # Remove host header to let httpx set it correctly
    headers.pop("host", None)

    # Read body (may be empty)
    body = await request.body()
    try