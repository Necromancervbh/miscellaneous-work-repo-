import asyncio
import json
import logging
from collections import defaultdict, deque
from datetime import datetime, timezone, timedelta
from typing import Deque, Dict, List, Optional

import aioredis
import numpy as np
from fastapi import (
    Depends,
    FastAPI,
    HTTPException,
    Request,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from pydantic import BaseModel, Field, validator
from sklearn.cluster import DBSCAN

# ----------------------------------------------------------------------
# Configuration
# ----------------------------------------------------------------------
REDIS_HOST = "localhost"
REDIS_PORT = 6379
REDIS_CHANNEL = "anomaly_alerts"

JWT_SECRET_KEY = "your-secret-key"
JWT_ALGORITHM = "HS256"
JWT_AUDIENCE = "alert_engine"

RATE_LIMIT_MAX_REQUESTS = 10  # max requests
RATE_LIMIT_WINDOW_SECONDS = 60  # per window

DBSCAN_EPS = 0.01  # epsilon for DBSCAN (scaled distance)
DBSCAN_MIN_SAMPLES = 3  # minimum points to form a cluster

PROCESS_INTERVAL_SECONDS = 30  # how often to run clustering

# ----------------------------------------------------------------------
# Logging
# ----------------------------------------------------------------------
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("alert_engine")

# ----------------------------------------------------------------------
# Pydantic models
# ----------------------------------------------------------------------
class AnomalyEvent(BaseModel):
    correlation_id: str = Field(..., description="Correlation identifier")
    timestamp: datetime = Field(..., description="Event timestamp in ISO8601")
    latitude: float = Field(..., ge=-90.0, le=90.0, description="Latitude")
    longitude: float = Field(..., ge=-180.0, le=180.0, description="Longitude")
    value: Optional[float] = Field(None, description="Optional anomaly value")

    @validator("timestamp", pre=True)
    def parse_timestamp(cls, v):
        if isinstance(v, str):
            return datetime.fromisoformat(v)
        return v


class Notification(BaseModel):
    correlation_id: str
    cluster_id: int
    count: int
    centroid_timestamp: datetime
    centroid_latitude: float
    centroid_longitude: float


# ----------------------------------------------------------------------
# JWT authentication
# ----------------------------------------------------------------------
security = HTTPBearer()


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> str:
    token = credentials.credentials
    try:
        payload = jwt.decode(
            token,
            JWT_SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
            audience=JWT_AUDIENCE,
        )
        user_id: str = payload.get("sub")
        if user_id is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token missing subject",
            )
        return user_id
    except JWTError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid token: {e}",
        )


# ----------------------------------------------------------------------
# Simple in‑memory rate limiter
# ----------------------------------------------------------------------
class RateLimiter:
    """
    Token bucket implementation using timestamps.
    Allows `max_requests` per `window_seconds`.
    """

    def __init__(self, max_requests: int, window_seconds: int):
        self.max_requests = max_requests
        self.window = timedelta(seconds=window_seconds)
        self.access_log: Dict[str, Deque[datetime]] = defaultdict(deque)
        self.lock = asyncio.Lock()

    async def is_allowed(self, user_id: str) -> bool:
        async with self.lock:
            now = datetime.now(timezone.utc)
            timestamps = self.access_log[user_id]

            # Remove timestamps outside the window
            while timestamps and now - timestamps[0] > self.window:
                timestamps.popleft()

            if len(timestamps) < self.max_requests:
                timestamps.append(now)
                return True
            return False


rate_limiter = RateLimiter(RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_SECONDS)

# ----------------------------------------------------------------------
# In‑memory storage for incoming events
# ----------------------------------------------------------------------
class EventStore:
    """
    Stores events grouped by correlation_id.
    Thread‑safe via asyncio.Lock.
    """

    def __init__(self):
        self.store: Dict[str, List[AnomalyEvent]] = defaultdict(list)
        self.lock = asyncio.Lock()

    async def add_event(self, event: AnomalyEvent):
        async with self.lock:
            self.store[event.correlation_id].append(event)

    async def snapshot_and_clear(self) -> Dict[str, List[AnomalyEvent]]:
        async with self.lock:
            snapshot = dict(self.store)
            self.store.clear()
            return snapshot


event_store = EventStore()

# ----------------------------------------------------------------------
# Redis publisher
# ----------------------------------------------------------------------
class RedisPublisher:
    def __init__(self, host: str, port: int):
        self.host = host
        self.port = port
        self.redis: Optional[aioredis.Redis] = None

    async def connect(self):
        self.redis = await aioredis.from_url(
            f"redis://{self.host}:{self.port}", encoding="utf-8", decode_responses=True
        )
        logger.info("Connected to Redis at %s:%s", self.host, self.port)