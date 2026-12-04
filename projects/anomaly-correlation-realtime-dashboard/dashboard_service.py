import os
import json
import asyncio
import logging
from datetime import datetime, timedelta
from typing import Dict, List, Set, Any

import jwt  # pyjwt
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Depends, Query, HTTPException, status
from fastapi.responses import HTMLResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ValidationError, Field
from aiokafka import AIOKafkaConsumer
from starlette.endpoints import WebSocketEndpoint
from starlette.websockets import WebSocketState

# ---------------------------------------------------------------------------
# Configuration (could be loaded from env or config files)
# ---------------------------------------------------------------------------
JWT_SECRET = os.getenv("JWT_SECRET", "your-secret-key")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
KAFKA_BOOTSTRAP_SERVERS = os.getenv(
    "KAFKA_BOOTSTRAP_SERVERS", "localhost:9092"
).split(",")
KAFKA_TOPIC = os.getenv("KAFKA_TOPIC", "alert_engine")
SLIDING_WINDOW_SECONDS = int(os.getenv("SLIDING_WINDOW_SECONDS", "300"))  # 5 minutes

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("dashboard_service")

# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------


class AlertMessage(BaseModel):
    """
    Represents a raw alert received from Kafka.
    Expected JSON schema:
        {
            "alert_id": "string",
            "correlation_id": "string",
            "timestamp": "ISO8601 string",
            "severity": "low|medium|high",
            "description": "string",
            "metadata": {...}
        }
    """
    alert_id: str
    correlation_id: str
    timestamp: datetime
    severity: str = Field(..., regex="^(low|medium|high)$")
    description: str
    metadata: Dict[str, Any] = {}


class AggregatedAlert(BaseModel):
    """
    Represents aggregated data for a correlation_id within the sliding window.
    """
    correlation_id: str
    window_start: datetime
    window_end: datetime
    alert_count: int
    severities: Dict[str, int]  # count per severity level
    latest_alert: AlertMessage


# ---------------------------------------------------------------------------
# JWT utilities
# ---------------------------------------------------------------------------


def decode_jwt(token: str) -> Dict[str, Any]:
    """
    Decode and verify JWT token.
    Raises HTTPException on failure.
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


async def get_current_user(token: str = Query(..., alias="token")) -> Dict[str, Any]:
    """
    FastAPI dependency that extracts and validates JWT from query parameter.
    """
    return decode_jwt(token)


# ---------------------------------------------------------------------------
# Aggregation logic
# ---------------------------------------------------------------------------


class AlertAggregator:
    """
    Maintains alerts per correlation_id within a sliding time window.
    """

    def __init__(self, window_seconds: int):
        self.window = timedelta(seconds=window_seconds)
        # correlation_id -> list of AlertMessage (ordered by timestamp)
        self._alerts: Dict[str, List[AlertMessage]] = {}
        self._lock = asyncio.Lock()

    async def add_alert(self, alert: AlertMessage) -> AggregatedAlert:
        """
        Add a new alert and return the updated aggregation for its correlation_id.
        """
        async with self._lock:
            alerts = self._alerts.setdefault(alert.correlation_id, [])
            alerts.append(alert)
            # Ensure list is sorted (Kafka may deliver out of order)
            alerts.sort(key=lambda a: a.timestamp)
            # Prune old alerts
            cutoff = datetime.utcnow() - self.window
            while alerts and alerts[0].timestamp < cutoff:
                alerts.pop(0)

            # Compute aggregation
            severities = {"low": 0, "medium": 0, "high": 0}
            for a in alerts:
                severities[a.severity] += 1

            aggregated = AggregatedAlert(
                correlation_id=alert.correlation_id,
                window_start=alerts[0].timestamp if alerts else alert.timestamp,
                window_end=alerts[-1].timestamp,
                alert_count=len(alerts),
                severities=severities,
                latest_alert=alerts[-1],
            )
            return aggregated

    async def get_all_aggregations(self) -> List[AggregatedAlert]:
        """
        Return current aggregations for all correlation_ids.
        """
        async with self._lock:
            result = []
            for cid, alerts in self._alerts.items():
                if not alerts:
                    continue
                severities = {"low": 0, "medium": 0, "high": 0}
                for a in alerts:
                    severities[a.severity] += 1
                agg = AggregatedAlert(
                    correlation_id=cid,
                    window_start=alerts[0].timestamp,
                    window_end=alerts[-1].timestamp,
                    alert_count=len(alerts),
                    severities=severities,
                    latest_alert=alerts[-1],
                )
                result.append(agg)
            return result


# ---------------------------------------------------------------------------
# WebSocket manager
# ---------------------------------------------------------------------------


class ConnectionManager:
    """
    Manages active WebSocket connections.
    """

    def __init__(self):
        self.active_connections: Set[WebSocket] = set()
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        async with self._lock:
            self.active_connections.add(websocket)
        logger.info(f"WebSocket client connected: {websocket.client}")

    async def disconnect(self, websocket: WebSocket):
        async with self._lock:
            self.active_connections.discard(websocket)
        logger.info(f"WebSocket client disconnected: {websocket.client}")

    async def broadcast(self, message: str):
        """
        Send a JSON string to all connected clients.
        """
        async with self._lock:
            websockets = list(self.active_connections)
        for ws in websockets:
            if ws.application_state != WebSocketState.CONNECTED:
                continue
            try:
                await ws.send_text(message)
            except Exception as exc:
                logger.error(f"Failed to send message to {ws.client}: {exc}")
                await self.disconnect(ws)


# ---------------------------------------------------------------------------
# FastAPI app and background tasks
# ---------------------------------------------------------------------------

app = FastAPI(title="Real-time Anomaly Correlation Dashboard")
manager = ConnectionManager()
aggregator = AlertAggregator(window_seconds=SLIDING_WINDOW_SECONDS)

# Queue for broadcasting aggregated alerts
broadcast_queue: asyncio.Queue[AggregatedAlert] = asyncio.Queue()


@app.on_event("startup")
async def startup_event():
    """
    Starts Kafka consumer and broadcast loop.
    """
    loop = asyncio.get_event_loop()
    loop.create_task(kafka_consumer_task())
    loop.create_task(broadcast_loop())
    logger.info("Dashboard service started.")


@app.on_event("shutdown