import os
import json
import hashlib
from datetime import datetime, timedelta
from typing import Any, Dict, Optional

import jwt
import redis
from cachetools import LRUCache, cached
from fastapi import FastAPI, Depends, HTTPException, Request, BackgroundTasks, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, validator

# --------------------------- Configuration ---------------------------

JWT_SECRET = os.getenv("JWT_SECRET", "your-secret-key")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
RATE_LIMIT_MAX = int(os.getenv("RATE_LIMIT_MAX", "100"))          # max requests
RATE_LIMIT_WINDOW = int(os.getenv("RATE_LIMIT_WINDOW", "60"))    # seconds

# Redis connection (singleton)
redis_client = redis.from_url(REDIS_URL, decode_responses=True)

# LRU cache for recent results (max 1024 entries)
result_cache = LRUCache(maxsize=1024)

# FastAPI app
app = FastAPI(title="Anomaly Correlation Orchestrator")

# --------------------------- Security ---------------------------

security = HTTPBearer()


def decode_jwt(token: str) -> Dict[str, Any]:
    """
    Decode JWT token and return payload.
    Raises HTTPException if token is invalid or expired.
    """
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has expired",
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token",
        )


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> Dict[str, Any]:
    """
    FastAPI dependency that extracts and validates JWT token.
    Returns the token payload (must contain 'sub' as user identifier).
    """
    token = credentials.credentials
    payload = decode_jwt(token)
    if "sub" not in payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token payload missing 'sub' claim",
        )
    return payload


# --------------------------- Rate Limiting ---------------------------

def rate_limit(user_id: str) -> None:
    """
    Simple fixed window rate limiter using Redis.
    Increments a counter keyed by user_id and sets an expiry equal to the window.
    Raises HTTPException if limit exceeded.
    """
    key = f"rate_limit:{user_id}"
    try:
        # Use pipeline for atomicity
        with redis_client.pipeline() as pipe:
            pipe.incr(key, 1)
            pipe.expire(key, RATE_LIMIT_WINDOW)
            current, _ = pipe.execute()
    except redis.RedisError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Rate limit service unavailable: {exc}",
        )
    if current > RATE_LIMIT_MAX:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded",
        )


async def enforce_rate_limit(
    user: Dict[str, Any] = Depends(get_current_user),
) -> None:
    """
    FastAPI dependency that enforces per‑user rate limiting.
    """
    user_id = str(user["sub"])
    rate_limit(user_id)


# --------------------------- Request Models ---------------------------

class AnomalyRequest(BaseModel):
    """
    Model representing a request to the orchestrator.
    """
    data: Dict[str, Any] = Field(..., description="Payload containing anomaly data")
    request_type: str = Field(..., description="One of: analytics, training, alerting")

    @validator("request_type")
    def validate_request_type(cls, v: str) -> str:
        allowed = {"analytics", "training", "alerting"}
        if v not in allowed:
            raise ValueError(f"request_type must be one of {allowed}")
        return v


# --------------------------- Caching ---------------------------

def _hash_request(req: AnomalyRequest) -> str:
    """
    Create a deterministic hash for a request.
    Formula: SHA256( json.dumps(sorted(data), separators=(',',':')) + request_type )
    """
    # Sort the data dict to ensure deterministic ordering
    data_str = json.dumps(req.data, sort_keys=True, separators=(",", ":"))
    raw = f"{data_str}|{req.request_type}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def cache_result(key: str, result: Any) -> None:
    """
    Store result in LRU cache.
    """
    result_cache[key] = {
        "timestamp": datetime.utcnow().isoformat(),
        "result": result,
    }


def get_cached_result(key: str) -> Optional[Dict[str, Any]]:
    """
    Retrieve cached result if present.
    """
    return result_cache.get(key)


# --------------------------- Queueing ---------------------------

def enqueue_task(service: str, payload: Dict[str, Any]) -> None:
    """
    Push a JSON payload onto a Redis list representing a service queue.
    Queue name: f"queue:{service}"
    """
    queue_name = f"queue:{service}"
    try:
        redis_client.rpush(queue_name, json.dumps(payload))
    except redis.RedisError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Failed to enqueue task for {service}: {exc}",
        )


def process_and_queue(request: AnomalyRequest, user_id: str) -> Dict[str, Any]:
    """
    Core logic:
    1. Check cache.
    2. If miss, enqueue request to appropriate service.
    3. Return placeholder response with queue acknowledgement.
    """
    cache_key = _hash_request(request)
    cached = get_cached_result(cache_key)
    if cached:
        return {
            "status": "cached",
            "cached_at": cached["timestamp"],
            "result": cached["result"],
        }

    # Build payload for downstream services
    payload = {
        "user_id": user_id,
        "request_type": request.request_type,
        "data": request.data,
        "received_at": datetime.utcnow().isoformat(),
    }

    # Enqueue to the specific service queue
    enqueue_task(request.request_type, payload)

    # Store a placeholder in cache indicating it is being processed
    cache_result(cache_key, {"status": "queued", "queue": request.request_type})

    return {
        "status": "queued",
        "queue": request.request_type,
        "message": "Request has been queued for processing",
    }


# --------------------------- Endpoint ---------------------------

@app.post("/orchestrate", dependencies=[Depends(enforce_rate_limit)])
async def orchestrate(
    request: AnomalyRequest,
    background_tasks: BackgroundTasks,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Entry point for orchestrating anomaly handling.
    - Authenticates via JWT.
    - Enforces per‑user rate limiting.