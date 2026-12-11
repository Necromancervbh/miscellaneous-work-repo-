import os
import json
from datetime import datetime
from typing import List, Dict, Any, Optional

import pandas as pd
import numpy as np
from fastapi import FastAPI, HTTPException, Query, Depends
from pydantic import BaseModel, Field, validator
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy import select, Table, Column, MetaData, DateTime, Float, text
from sqlalchemy.orm import sessionmaker
from sklearn.decomposition import PCA
from statsmodels.tsa.seasonal import STL

# ----------------------------------------------------------------------
# Configuration
# ----------------------------------------------------------------------
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+asyncpg://user:password@localhost:5432/anomaly_db"
)

engine = create_async_engine(DATABASE_URL, echo=False, future=True)
async_session_factory = sessionmaker(
    engine, expire_on_commit=False, class_=AsyncSession
)

metadata = MetaData()
# Assuming a table with columns: id (int), event_time (timestamp), value1..valueN (float)
# For flexibility we load columns dynamically.
correlation_events = Table(
    "correlation_events",
    metadata,
    Column("id", Float, primary_key=True),
    Column("event_time", DateTime, nullable=False),
    # Additional numeric columns are loaded at runtime via reflection if needed.
)

# ----------------------------------------------------------------------
# Pydantic models
# ----------------------------------------------------------------------
class AnalyticsRequest(BaseModel):
    start: datetime = Field(..., description="Start datetime for the query window")
    end: datetime = Field(..., description="End datetime for the query window")
    window: int = Field(
        30,
        ge=1,
        description="Rolling window size in number of observations for PCA"
    )
    confidence: float = Field(
        0.95,
        gt=0.0,
        lt=1.0,
        description="Confidence level for Bayesian credible intervals"
    )

    @validator("end")
    def end_must_be_after_start(cls, v, values):
        if "start" in values and v <= values["start"]:
            raise ValueError("end must be after start")
        return v


class PCAResult(BaseModel):
    components: List[List[float]]
    explained_variance_ratio: List[float]


class STLResult(BaseModel):
    trend: List[float]
    seasonal: List[float]
    resid: List[float]


class CredibleInterval(BaseModel):
    lower: List[float]
    upper: List[float]


class AnalyticsResponse(BaseModel):
    timestamps: List[datetime]
    pca: PCAResult
    stl: STLResult
    credible_interval: CredibleInterval


# ----------------------------------------------------------------------
# Dependency
# ----------------------------------------------------------------------
async def get_db() -> AsyncSession:
    async with async_session_factory() as session:
        yield session


# ----------------------------------------------------------------------
# Core analytics functions
# ----------------------------------------------------------------------
def _validate_numeric_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Ensure all columns used for analytics are numeric.
    Non‑numeric columns are dropped.
    """
    numeric_df = df.select_dtypes(include=[np.number])
    if numeric_df.empty:
        raise ValueError("No numeric columns available for analysis.")
    return numeric_df


def compute_rolling_pca(df: pd.DataFrame, window: int) -> PCAResult:
    """
    Compute rolling PCA over the dataframe.
    Formula: For each window W_t, compute covariance Σ_t and eigen‑decompose:
        Σ_t = (1/(n-1)) * (X_t - μ_t)^T (X_t - μ_t)
        PCA components = eigenvectors of Σ_t
    Returns the last window's components and explained variance ratio.
    """
    numeric_df = _validate_numeric_columns(df)
    if len(numeric_df) < window:
        raise ValueError("Not enough data points for the requested rolling window.")
    # Use the most recent window for output
    recent_window = numeric_df.iloc[-window:]
    pca = PCA()
    pca.fit(recent_window.values)
    components = pca.components_.tolist()
    explained_variance_ratio = pca.explained_variance_ratio_.tolist()
    return PCAResult(components=components, explained_variance_ratio=explained_variance_ratio)


def compute_stl(df: pd.DataFrame, period: Optional[int] = None) -> STLResult:
    """
    Apply STL decomposition to each numeric column independently and
    aggregate the results by averaging across columns.
    """
    numeric_df = _validate_numeric_columns(df)
    if period is None:
        period = max(2, int(len(numeric_df) / 2))
    trends, seasonals, residus = [], [], []
    for col in numeric_df.columns:
        series = numeric_df[col].astype(float)
        stl = STL(series, period=period, robust=True)
        res = stl.fit()
        trends.append(res.trend.values)
        seasonals.append(res.seasonal.values)
        residus.append(res.resid.values)
    # Average across columns
    trend_avg = np.mean(trends, axis=0).tolist()
    seasonal_avg = np.mean(seasonals, axis=0).tolist()
    resid_avg = np.mean(residus, axis=0).tolist()
    return STLResult(trend=trend_avg, seasonal=seasonal_avg, resid=resid_avg)


def compute_credible_intervals(df: pd.DataFrame, confidence: float) -> CredibleInterval:
    """
    Compute Bayesian credible intervals assuming normal posterior.
    For each timestamp, compute mean μ and standard deviation σ across variables,
    then interval = μ ± z * σ where z is the quantile of the standard normal.
    """
    numeric_df = _validate_numeric_columns(df)
    means = numeric_df.mean(axis=1).values
    stds = numeric_df.std(axis=1, ddof=1).values
    # Compute z for two‑sided interval
    from scipy.stats import norm

    alpha = 1.0 - confidence
    z = norm.ppf(1 - alpha / 2)
    lower = (means - z * stds).tolist()
    upper = (means + z * stds).tolist()
    return CredibleInterval(lower=lower, upper=upper)


async def fetch_correlation_events(
    session: AsyncSession,
    start: datetime,
    end: datetime
) -> pd.DataFrame:
    """
    Retrieve correlation events from the database within the time window.
    Returns a DataFrame indexed by event_time.
    """
    stmt = select(correlation_events).where(
        correlation_events.c.event_time >= start,
        correlation_events.c.event_time <= end,
    ).order_by(correlation_events.c.event_time)
    result = await session.execute(stmt)
    rows = result.fetchall()
    if not rows:
        raise HTTPException(status_code=404, detail="No correlation events found for the given period.")
    # Convert to DataFrame
    data = [dict(row) for row in rows]
    df = pd.DataFrame(data)
    if "event_time" not in df.columns:
        raise RuntimeError("Database schema missing 'event_time' column.")
    df.set_index("event_time", inplace=True)
    # Ensure timestamps are sorted
    df.sort_index(inplace=True)
    return df


# ----------------------------------------------------------------------
# FastAPI application
# ----------------------------------------------------------------------
app = FastAPI(title="Anomaly Correlation Analytics Service")


@app.get("/analytics", response_model=AnalyticsResponse)
async def analytics_endpoint(
    start: datetime = Query(..., description="Start datetime (ISO 8601)"),
    end: datetime = Query(..., description="End datetime (ISO 8601)"),
    window: int = Query(30, ge=1, description="Rolling window size for PCA"),
    confidence: float = Query(0.95, gt=0.0, lt=1.0, description="Confidence level for credible intervals"),
    db: AsyncSession = Depends(get_db),
):
    """
    Endpoint that:
    1. Queries stored correlation events.
    2. Computes rolling PCA, STL decomposition, and Bayesian credible intervals.
    3. Returns a JSON payload suitable for dashboard rendering.
    """
    # Input validation handled by FastAPI/Pydantic
    try: