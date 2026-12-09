import os
import time
import asyncio
from typing import Dict, Any, List

import jwt  # PyJWT
import httpx
from fastapi import FastAPI, Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, ValidationError

# ----------------------------------------------------------------------
# Configuration (could be overridden by environment variables)
# ----------------------------------------------------------------------
SCHEDULER_SERVICE_URL = os.getenv("SCHEDULER_SERVICE_URL", "http://localhost:8001/schedule")
KNOWLEDGE_GRAPH_SERVICE_URL = os.getenv(
    "KNOWLEDGE_GRAPH_SERVICE_URL", "http://localhost:8002/graph"
)
BAYESIAN_ROOT_CAUSE_SERVICE_URL = os.getenv(
    "BAYESIAN_ROOT_CAUSE_SERVICE_URL", "http://localhost:8003/rootcause"
)

JWT_SECRET = os.getenv("JWT_SECRET", "supersecretkey")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")

# Rate limiting: max requests per user per minute
RATE_LIMIT = int(os.getenv("RATE_LIMIT_PER_MINUTE", "60"))
RATE_LIMIT_WINDOW = 60  # seconds

# ----------------------------------------------------------------------
# FastAPI app initialization
# ----------------------------------------------------------------------
app = FastAPI(title="Anomaly Correlation Unified API")

# ----------------------------------------------------------------------
# Security utilities
# ----------------------------------------------------------------------
bearer_scheme = HTTPBearer(auto_error=False)


def decode_jwt(token: str) -> Dict[str, Any]:
    """
    Decode a JWT token and return its payload.
    Raises jwt.PyJWTError if verification fails.
    """
    return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
) -> str:
    """
    FastAPI dependency that validates JWT and extracts the `sub` claim as user identifier.
    """
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header",
        )
    token = credentials.credentials
    try:
        payload = decode_jwt(token)
        user_id: str = payload.get("sub")
        if not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token does not contain subject (sub) claim",
            )
        return user_id
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid token: {str(exc)}",
        )


# ----------------------------------------------------------------------
# Simple in‑memory rate limiter (token bucket per user)
# ----------------------------------------------------------------------
class RateLimiter:
    """
    Implements a fixed‑window rate limiter per user.
    """

    def __init__(self, max_requests: int, window_seconds: int):
        self.max_requests = max_requests
        self.window = window_seconds
        self._records: Dict[str, List[float]] = {}

    def is_allowed(self, user_id: str) -> bool:
        now = time.time()
        timestamps = self._records.get(user_id, [])
        # Remove timestamps outside the current window
        timestamps = [ts for ts in timestamps if now - ts < self.window]
        if len(timestamps) >= self.max_requests:
            self._records[user_id] = timestamps  # prune stale entries
            return False
        timestamps.append(now)
        self._records[user_id] = timestamps
        return True


rate_limiter = RateLimiter(RATE_LIMIT, RATE_LIMIT_WINDOW)


async def enforce_rate_limit(user_id: str = Depends(get_current_user)):
    if not rate_limiter.is_allowed(user_id):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded",
        )
    return user_id


# ----------------------------------------------------------------------
# Request / Response models
# ----------------------------------------------------------------------
class CorrelateRequest(BaseModel):
    anomaly_id: str = Field(..., description="Identifier of the anomaly to correlate")
    parameters: Dict[str, Any] = Field(
        default_factory=dict, description="Optional additional parameters"
    )


class ServicePayload(BaseModel):
    """
    Generic model for payloads returned by downstream services.
    Each service is expected to return a JSON object with at least a `score` field.
    """
    score: float = Field(..., ge=0.0, le=1.0, description="Confidence score from the service")
    details: Dict[str, Any] = Field(default_factory=dict)


class UnifiedResponse(BaseModel):
    anomaly_id: str
    combined_score: float = Field(..., description="Weighted combined score")
    confidence: float = Field(..., description="Kalman‑filter based confidence")
    merged_details: Dict[str, Any]


# ----------------------------------------------------------------------
# Helper functions for downstream calls
# ----------------------------------------------------------------------
async def fetch_service(url: str, payload: Dict[str, Any]) -> ServicePayload:
    """
    Calls a downstream service via HTTP POST and parses its JSON response.
    Raises HTTPException on network or validation errors.
    """
    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            response = await client.post(url, json=payload)
            response.raise_for_status()
            data = response.json()
            return ServicePayload(**data)
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Error contacting service at {url}: {str(exc)}",
            )
        except ValidationError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Invalid payload from service at {url}: {exc.errors()}",
            )


# ----------------------------------------------------------------------
# Weighted scoring and Kalman filter implementation
# ----------------------------------------------------------------------
class KalmanFilter:
    """
    Simple 1‑dimensional Kalman filter for confidence estimation.

    Prediction step:
        x̂ₖ⁻ = x̂ₖ₋₁          (state estimate unchanged)
        Pₖ⁻ = Pₖ₋₁ + Q        (process noise Q)

    Update step with measurement zₖ:
        Kₖ = Pₖ⁻ / (Pₖ⁻ + R)  (Kalman gain)
        x̂ₖ = x̂ₖ⁻ + Kₖ (zₖ - x̂ₖ⁻)   (state update)
        Pₖ = (1 - Kₖ) Pₖ⁻               (estimate covariance)

    For this use‑case we fix Q (process variance) and R (measurement variance).
    """
    def __init__(self, init_estimate: float = 0.5, init_error: float = 1.0, q: float = 0.01, r: float = 0.1):
        self.x = init_estimate  # state estimate
        self.P = init_error     # estimate error covariance
        self.Q = q              # process variance
        self.R = r              # measurement variance

    def update(self, measurement: float) -> float:
        # Prediction
        self.P = self.P + self.Q

        # Kalman gain
        K = self.P / (self.P + self.R)

        # Update estimate with measurement
        self.x = self.x + K * (measurement -