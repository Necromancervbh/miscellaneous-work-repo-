import os
import time
import logging
from datetime import datetime, timedelta
from typing import List, Dict, Any, Optional

import jwt  # PyJWT
from fastapi import FastAPI, Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel, BaseSettings, ValidationError
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.interval import IntervalTrigger
from cachetools import LRUCache
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# -------------------- Settings -------------------- #
class Settings(BaseSettings):
    JWT_SECRET_KEY: str = os.getenv("JWT_SECRET_KEY", "supersecretkey")
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    RATE_LIMIT: str = "5/minute"  # 5 requests per minute per IP
    LRU_CACHE_SIZE: int = 100
    SCHEDULER_INTERVAL_SECONDS: int = 60  # run orchestrator every 60 seconds

    class Config:
        env_file = ".env"

settings = Settings()

# -------------------- JWT Utilities -------------------- #
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="token")

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """
    Create a JWT token.
    Formula: token = base64url_encode(header) + '.' + base64url_encode(payload) + '.' + signature
    """
    to_encode = data.copy()
    expire = datetime.utcnow() + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return encoded_jwt

def decode_access_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

# -------------------- User Model -------------------- #
class Token(BaseModel):
    access_token: str
    token_type: str

class User(BaseModel):
    username: str

# In a real app, replace with proper user store
FAKE_USERS_DB = {
    "alice": {"username": "alice", "password": "wonderland"},
    "bob": {"username": "bob", "password": "builder"},
}

def authenticate_user(username: str, password: str) -> Optional[User]:
    user = FAKE_USERS_DB.get(username)
    if not user or user["password"] != password:
        return None
    return User(username=username)

async def get_current_user(token: str = Depends(oauth2_scheme)) -> User:
    payload = decode_access_token(token)
    username: str = payload.get("sub")
    if username is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload")
    user = FAKE_USERS_DB.get(username)
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return User(username=username)

# -------------------- Orchestrator Stub -------------------- #
def orchestrator_run() -> Dict[str, Any]:
    """
    Placeholder for the real orchestrator logic.
    Returns a dict with a timestamp and a dummy anomaly correlation result.
    """
    result = {
        "timestamp": datetime.utcnow().isoformat(),
        "correlation_score": round(0.5 + 0.5 * (time.time() % 1), 3),  # pseudo-random score
        "details": "Sample anomaly correlation data"
    }
    logger.info("Orchestrator executed: %s", result)
    return result

# -------------------- LRU Cache -------------------- #
cache = LRUCache(maxsize=settings.LRU_CACHE_SIZE)

def store_result(result: Dict[str, Any]) -> None:
    """
    Store result in LRU cache using its timestamp as key.
    """
    key = result["timestamp"]
    cache[key] = result
    logger.debug("Result stored in cache under key %s", key)

def get_recent_results(limit: int = 10) -> List[Dict[str, Any]]:
    """
    Retrieve the most recent `limit` results from the cache, ordered by timestamp descending.
    """
    # Cache keys are timestamps; sort them descending
    sorted_keys = sorted(cache.keys(), reverse=True)[:limit]
    return [cache[k] for k in sorted_keys]

# -------------------- Scheduler -------------------- #
scheduler = BackgroundScheduler()

def scheduled_job():
    try:
        result = orchestrator_run()
        store_result(result)
    except Exception as e:
        logger.exception("Error during scheduled orchestrator run: %s", e)

scheduler.add_job(
    func=scheduled_job,
    trigger=IntervalTrigger(seconds=settings.SCHEDULER_INTERVAL_SECONDS),
    id="orchestrator_job",
    name="Run orchestrator periodically",
    replace_existing=True,
)
scheduler.start()
logger.info("APScheduler started with interval %s seconds", settings.SCHEDULER_INTERVAL_SECONDS)

# -------------------- Rate Limiting -------------------- #
limiter = Limiter(key_func=get_remote_address, default_limits=[settings.RATE_LIMIT])
app = FastAPI(title="Anomaly Correlation Scheduler Service")
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# -------------------- API Endpoints -------------------- #
@app.post("/token", response_model=Token, tags=["auth"])
@limiter.limit(settings.RATE_LIMIT)
async def login(form_data: OAuth2PasswordRequestForm = Depends()):
    """
    Authenticate user and return JWT token.
    """
    user = authenticate_user(form_data.username, form_data.password)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect username or password")
    access_token = create_access_token(data={"sub": user.username})
    return {"access_token": access_token, "token_type": "bearer"}

@app.get("/results", tags=["results"])
@limiter.limit(settings.RATE_LIMIT)
async def read_recent_results(limit: int = 10, current_user: User = Depends(get_current_user)):
    """
    Return the most recent orchestrator results.
    """
    if limit <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Limit must be positive")
    results = get_recent_results(limit=limit)
    return {"results": results, "count": len(results)}

@app.post("/run", tags=["orchestrator"])
@limiter.limit(settings.RATE_LIMIT)
async def trigger_orchestrator(current_user: User = Depends(get_current_user)):
    """
    Manually trigger the orchestrator outside of the scheduled interval.
    """
    try:
        result = orchestrator_run()
        store_result(result)
        return {"detail": "Orchestrator executed", "result": result}
    except Exception as e:
        logger.exception("Manual orchestrator execution failed")
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(e))

# -------------------- Shutdown Hook -------------------- #
@app.on_event("shutdown")
def shutdown_event():
    scheduler.shutdown()
    logger.info("Scheduler shut down gracefully")