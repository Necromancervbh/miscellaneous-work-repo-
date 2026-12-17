import math
from typing import List, Optional

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, validator

app = FastAPI(title="Anomaly Forecasting Engine", version="1.0.0")


class ForecastRequest(BaseModel):
    """
    Request model for the forecasting endpoint.

    Attributes
    ----------
    series: List[float]
        The observed time‑series values. Must contain at least two points.
    threshold_sigma: float, optional
        Number of standard deviations used to compute the anomaly probability.
        Defaults to 3.0 (≈99.7% confidence interval for a normal distribution).
    """
    series: List[float] = Field(..., min_items=2, description="Observed time‑series values")
    threshold_sigma: Optional[float] = Field(
        3.0,
        gt=0,
        description="Sigma threshold for anomaly detection (must be > 0)",
    )

    @validator("series")
    def series_must_be_finite(cls, v):
        if not all(math.isfinite(x) for x in v):
            raise ValueError("All series values must be finite numbers")
        return v


class ForecastResponse(BaseModel):
    """
    Response model containing the next‑step prediction and anomaly probability.
    """
    next_mean: float = Field(..., description="Predicted mean of the next observation")
    next_std: float = Field(..., description="Predicted standard deviation of the next observation")
    anomaly_probability: float = Field(
        ..., ge=0.0, le=1.0, description="Probability that the next observation is an anomaly"
    )
    message: Optional[str] = Field(None, description="Optional informational message")


class ForecastService:
    """
    Service that encapsulates Kalman filtering and Bayesian anomaly inference.

    The Kalman filter assumes a simple constant‑velocity model:

        x_k   = F * x_{k-1} + w_k,   w_k ~ N(0, Q)
        z_k   = H * x_k + v_k,       v_k ~ N(0, R)

    where

        F = [[1, dt],
             [0,  1]]          (state transition)
        H = [1, 0]               (observation matrix)
        Q = q * I_2              (process noise covariance)
        R = r                    (measurement noise variance)

    The parameters dt, q, r are fixed for simplicity.
    """

    def __init__(self, dt: float = 1.0, q: float = 1e-5, r: float = 1e-2):
        self.dt = dt
        self.F = np.array([[1.0, self.dt], [0.0, 1.0]])
        self.H = np.array([[1.0, 0.0]])
        self.Q = q * np.eye(2)
        self.R = np.array([[r]])

    def _run_kalman_filter(self, series: List[float]) -> tuple[np.ndarray, np.ndarray]:
        """
        Executes the Kalman filter over the provided series.

        Returns
        -------
        x : np.ndarray, shape (2, 1)
            Posterior state estimate after processing the entire series.
        P : np.ndarray, shape (2, 2)
            Posterior covariance matrix associated with ``x``.
        """
        # Initial state: level = first observation, trend = 0
        x = np.array([[series[0]], [0.0]])
        # Initial covariance: relatively high uncertainty
        P = np.eye(2)

        for z in series[1:]:
            # Predict
            x_pred = self.F @ x
            P_pred = self.F @ P @ self.F.T + self.Q

            # Update
            z_vec = np.array([[z]])
            y = z_vec - self.H @ x_pred                     # Innovation
            S = self.H @ P_pred @ self.H.T + self.R         # Innovation covariance
            K = P_pred @ self.H.T @ np.linalg.inv(S)        # Kalman gain

            x = x_pred + K @ y
            P = (np.eye(2) - K @ self.H) @ P_pred

        return x, P

    def _predict_next(self, x: np.ndarray, P: np.ndarray) -> tuple[float, float]:
        """
        Predicts the next observation mean and standard deviation.

        Returns
        -------
        mean : float
            Expected value of the next observation.
        std : float
            Standard deviation (sqrt of variance) of the prediction.
        """
        x_pred = self.F @ x
        P_pred = self.F @ P @ self.F.T + self.Q

        mean = (self.H @ x_pred).item()
        var = (self.H @ P_pred @ self.H.T + self.R).item()
        std = math.sqrt(var) if var > 0 else 0.0
        return mean, std

    def _anomaly_probability(self, mean: float, std: float, threshold_sigma: float) -> float:
        """
        Computes the probability that the next observation deviates
        more than ``threshold_sigma`` standard deviations from the mean.

        For a normal distribution N(mean, std^2),

            P(|X - mean| > k*std) = 2 * (1 - Φ(k))

        where Φ is the CDF of the standard normal distribution.

        Returns
        -------
        prob : float
            Anomaly probability in the range [0, 1].
        """
        if std <= 0:
            return 0.0
        k = threshold_sigma
        # Using the survival function for numerical stability
        from scipy.stats import norm

        prob = 2.0 * norm.sf(k)
        return prob

    def forecast(self, request: ForecastRequest) -> ForecastResponse:
        """
        Orchestrates the full pipeline: Kalman filtering, next‑step prediction,
        and Bayesian anomaly probability computation.

        Parameters
        ----------
        request : ForecastRequest
            Validated request payload.

        Returns
        -------
        ForecastResponse
            Prediction and anomaly probability.
        """
        try:
            x, P = self._run_kalman_filter(request.series)
            mean, std = self._predict_next(x, P)
            prob = self._anomaly_probability(mean, std, request.threshold_sigma)
            return ForecastResponse(
                next_mean=mean,
                next_std=std,
                anomaly_probability=prob,
                message="Forecast computed successfully",
            )
        except np.linalg.LinAlgError as e:
            raise HTTPException(status_code=500, detail=f"Linear algebra error: {str(e)}")
        except Exception as e:
            raise HTTP