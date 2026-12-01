import os
import logging
import time
from datetime import datetime, timedelta
from typing import Optional, Dict, Any

import jwt  # PyJWT
import httpx
import redis.asyncio as redis
from fastapi import (
    FastAPI,
    Depends,
    HTTPException,
    status,
    Request,
    Header,
    BackgroundTasks,
)
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, BaseSettings, Field, ValidationError

# ----------------------------------------------------------------------
# Configuration
# ----------------------------------------------------------------------


class Settings(BaseSettings):
    # JWT settings
    jwt_secret_key: str = Field(..., env="JWT_SECRET_KEY")
    jwt_algorithm: str = Field("HS256", env="JWT_ALGORITHM")
    jwt_access_token_expires_minutes: int = Field(60, env="JWT_ACCESS_TOKEN_EXPIRES_MINUTES")

    # Redis settings for rate limiting
    redis_url: str = Field("redis://localhost:6379/0", env="REDIS_URL")
    rate_limit_requests: int = Field(30, env="RATE_LIMIT_REQUESTS")
    rate_limit_seconds: int = Field(60, env="RATE_LIMIT_SECONDS")

    # Downstream services URLs
    training_service_url: str = Field(..., env="TRAINING_SERVICE_URL")
    pipeline_service_url: str = Field(..., env="PIPELINE_SERVICE_URL")
    dashboard_service_url: str = Field(..., env="DASHBOARD_SERVICE_URL")
    alerting_service_url: str = Field(..., env="ALERTING_SERVICE_URL")

    # Celery broker URL
    celery_broker_url: str = Field("redis://localhost:6379/1", env="CELERY_BROKER_URL")
    celery_backend_url: str = Field("redis://localhost:6379/2", env="CELERY_BACKEND_URL")

    class Config:
        env_file = ".env"
        case_sensitive = True


settings = Settings()

# ----------------------------------------------------------------------
# Logging
# ----------------------------------------------------------------------


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("gateway_service")

# ----------------------------------------------------------------------
# JWT utilities
# ----------------------------------------------------------------------


def create_access_token(data: Dict[str, Any], expires_delta: Optional[timedelta] = None) -> str:
    """
    Create a JWT access token.

    :param data: Payload to encode.
    :param expires_delta: Optional expiration delta.
    :return: Encoded JWT string.
    """
    to_encode = data.copy()
    now = datetime.utcnow()
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(minutes=settings.jwt_access_token_expires_minutes)
    to_encode.update({"exp": expire, "iat": now})
    encoded_jwt = jwt.encode(to_encode, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    return encoded_jwt


def decode_access_token(token: str) -> Dict[str, Any]:
    """
    Decode a JWT access token.

    :param token: JWT string.
    :return: Decoded payload.
    :raises HTTPException: If token is invalid or expired.
    """
    try:
        payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has expired"
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token"
        )


# ----------------------------------------------------------------------
# Authentication dependency
# ----------------------------------------------------------------------


security = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> Dict[str, Any]:
    """
    FastAPI dependency that validates JWT and returns user payload.

    :param credentials: Authorization header credentials.
    :return: User payload dictionary.
    """
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated"
        )
    token = credentials.credentials
    payload = decode_access_token(token)
    # Ensure required fields exist
    if "sub" not in payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Token missing subject"
        )
    return payload


# ----------------------------------------------------------------------
# Rate limiting dependency
# ----------------------------------------------------------------------


redis_client: Optional[redis.Redis] = None


async def get_redis() -> redis.Redis:
    global redis_client
    if redis_client is None:
        redis_client = redis.from_url(settings.redis_url, decode_responses=True)
    return redis_client


async def rate_limiter(user: Dict[str, Any]) -> None:
    """
    Enforces per-user rate limiting using Redis.

    Formula: allowed_requests = rate_limit_requests per rate_limit_seconds.
    """
    redis_conn = await get_redis()
    user_id = str(user["sub"])
    key = f"rl:{user_id}"
    try:
        # Use a Lua script to ensure atomicity of INCR and EXPIRE
        script = """
        local current = redis.call('INCR', KEYS[1])
        if tonumber(current) == 1 then
            redis.call('EXPIRE', KEYS[1], ARGV[1])
        end
        return current
        """
        current = await redis_conn.eval(script, 1, key, settings.rate_limit_seconds)
        if int(current) > settings.rate_limit_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded",
            )
    except redis.RedisError as e:
        logger.error(f"Redis error during rate limiting: {e}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Rate limiting service unavailable",
        )


# ----------------------------------------------------------------------
# Celery configuration
# ----------------------------------------------------------------------


from celery import Celery

celery_app = Celery(
    "gateway_tasks",
    broker=settings.celery_broker_url,
    backend=settings.celery_backend_url,
)


@celery_app.task(name="gateway.long_running_task")
def long_running_task(task_name: str, payload: dict) -> dict:
    """
    Example Celery task placeholder.
    In a real deployment, this would trigger actual processing.
    """
    logger.info(f"Started Celery task {task_name} with payload {payload}")
    # Simulate work
    time.sleep(5)
    result = {"status": "completed", "task": task_name, "payload": payload}
    logger.info(f"Completed Celery task {task_name}")
    return result


# ----------------------------------------------------------------------
# Request models
# ----------------------------------------------------------------------


class TrainingRequest(BaseModel):
    model_name: str = Field(..., min_length=1)
    parameters: Dict[str, Any] = Field(default_factory=dict)


class PipelineRequest(BaseModel):
    pipeline_id: str = Field(..., min_length=1)
    data: Dict[str, Any] = Field(...)


class DashboardQuery(BaseModel):
    metric: str = Field(..., min_length=1)
    start_time: datetime
    end_time: datetime


class AlertRequest(BaseModel):
    severity: str = Field(..., regex="^(low|medium|high)$")
    message: str = Field(..., min_length=1)


# ----------------------------------------------------------------------
# FastAPI application
# ----------------------------------------------------------------------


app = FastAPI(title="Anomaly Correlation API Gateway")


# ----------------------------------------------------------------------
# Helper for proxying requests
# ----------------------------------------------------------------------


async def proxy_request(
    method: str,
    url: str,
    json_body: Optional[dict] = None,
    headers: Optional[dict] = None,
) -> Any:
    """
    Proxy an HTTP request to a downstream service.

    :param method: HTTP method (GET