import os
import json
from typing import List, Dict, Tuple, Any
from functools import lru_cache

import numpy as np
import requests
from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field, conint

# ----------------------------------------------------------------------
# Configuration
# ----------------------------------------------------------------------
TRAINING_SERVICE_BASE_URL = os.getenv(
    "TRAINING_SERVICE_BASE_URL", "http://localhost:8001"
)

# Endpoint on the training service that returns recent anomaly scores.
# Expected response format:
# {
#   "models": [
#     {"model_id": "model_1", "scores": [0.1, 0.2, ...]},
#     {"model_id": "model_2", "scores": [0.05, 0.07, ...]},
#     ...
#   ]
# }
RECENT_ANOMALY_ENDPOINT = f"{TRAINING_SERVICE_BASE_URL}/api/recent_anomaly_scores"

# ----------------------------------------------------------------------
# FastAPI app
# ----------------------------------------------------------------------
app = FastAPI(title="Anomaly Correlation Analytics Service")


# ----------------------------------------------------------------------
# Pydantic models
# ----------------------------------------------------------------------
class CorrelationPair(BaseModel):
    model_a: str = Field(..., description="Identifier of the first model")
    model_b: str = Field(..., description="Identifier of the second model")
    correlation: float = Field(
        ..., description="Pearson correlation coefficient between the two series"
    )


class CorrelationResponse(BaseModel):
    top_pairs: List[CorrelationPair] = Field(
        ..., description="List of top correlated model pairs"
    )
    total_pairs: int = Field(..., description="Total number of evaluated model pairs")
    limit: int = Field(..., description="Number of pairs returned in the response")


# ----------------------------------------------------------------------
# Helper functions
# ----------------------------------------------------------------------
def _raise_service_unavailable(detail: str) -> None:
    """Raise a 502 Bad Gateway error indicating the training service is unavailable."""
    raise HTTPException(status_code=502, detail=detail)


@lru_cache(maxsize=256)
def _fetch_anomaly_series(model_id: str) -> np.ndarray:
    """
    Fetch the anomaly score series for a given model from the training service.
    Results are cached using an LRU cache to avoid repeated network calls.

    Formula for Pearson correlation (used later):
        r = Σ((xi - μx)(yi - μy)) / (σx σy (n - 1))

    Returns:
        np.ndarray: 1‑D array of anomaly scores.
    """
    url = f"{TRAINING_SERVICE_BASE_URL}/api/models/{model_id}/anomaly_scores"
    try:
        response = requests.get(url, timeout=5)
        response.raise_for_status()
    except requests.RequestException as exc:
        _raise_service_unavailable(
            f"Failed to fetch anomaly scores for model '{model_id}': {str(exc)}"
        )
    try:
        data = response.json()
        scores = data.get("scores")
        if not isinstance(scores, list):
            raise ValueError("Invalid 'scores' format")
        return np.asarray(scores, dtype=np.float64)
    except (ValueError, json.JSONDecodeError) as exc:
        _raise_service_unavailable(
            f"Malformed response for model '{model_id}': {str(exc)}"
        )


def _fetch_recent_model_ids() -> List[str]:
    """
    Retrieve a list of model identifiers that have recent anomaly scores.
    The endpoint is expected to return a JSON payload with a 'models' key.

    Returns:
        List[str]: List of model identifiers.
    """
    try:
        response = requests.get(RECENT_ANOMALY_ENDPOINT, timeout=5)
        response.raise_for_status()
    except requests.RequestException as exc:
        _raise_service_unavailable(
            f"Failed to fetch recent model list: {str(exc)}"
        )
    try:
        payload = response.json()
        models = payload.get("models")
        if not isinstance(models, list):
            raise ValueError("Invalid 'models' format")
        model_ids = [m["model_id"] for m in models if "model_id" in m]
        if not model_ids:
            raise ValueError("No model IDs found in response")
        return model_ids
    except (ValueError, json.JSONDecodeError) as exc:
        _raise_service_unavailable(f"Malformed recent model response: {str(exc)}")


def _compute_pearson_correlation(series_x: np.ndarray, series_y: np.ndarray) -> float:
    """
    Compute the Pearson correlation