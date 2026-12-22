import os
import sys
import logging
from typing import Any, Tuple, Optional

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.decomposition import PCA
from sklearn.cluster import DBSCAN
from sklearn.pipeline import Pipeline
from sklearn.metrics import silhouette_score
from sklearn.exceptions import NotFittedError

# Configure logger
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s - %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)

__all__ = [
    "KalmanSmoother",
    "AnomalyInsightTrainer",
    "load_time_series",
]


class KalmanSmoother(BaseEstimator, TransformerMixin):
    """
    Simple Kalman filter based smoother for multivariate time‑series.

    The implementation assumes a linear Gaussian state‑space model with
    identity transition and observation matrices. For each feature the
    filter is applied independently.

    Mathematical model:
        x_{t}   = A x_{t-1} + w_{t},   w_{t} ~ N(0, Q)
        y_{t}   = H x_{t}   + v_{t},   v_{t} ~ N(0, R)

    where we set A = I, H = I, Q = q*I, R = r*I.
    The smoother uses the standard Kalman equations for prediction
    and update, followed by a Rauch‑Tung‑Striebel (RTS) backward pass.
    """

    def __init__(self, process_variance: float = 1e-3, measurement_variance: float = 1e-1):
        """
        Parameters
        ----------
        process_variance : float, default=1e-3
            Variance of the process noise (Q). Must be positive.
        measurement_variance : float, default=1e-1
            Variance of the measurement noise (R). Must be positive.
        """
        if process_variance <= 0:
            raise ValueError("process_variance must be positive.")
        if measurement_variance <= 0:
            raise ValueError("measurement_variance must be positive.")
        self.process_variance = float(process_variance)
        self.measurement_variance = float(measurement_variance)

    def fit(self, X: np.ndarray, y: Optional[Any] = None) -> "KalmanSmoother":
        """
        Fit does nothing – the smoother is parameter‑free after construction.
        """
        X = self._validate_input(X)
        self.n_features_ = X.shape[1]
        return self

    def transform(self, X: np.ndarray) -> np.ndarray:
        """
        Apply Kalman smoothing to each column of X.

        Parameters
        ----------
        X : np.ndarray, shape (n_samples, n_features)
            Input time‑series data.

        Returns
        -------
        X_smooth : np.ndarray, shape (n_samples, n_features)
            Smoothed data.
        """
        X = self._validate_input(X)
        if not hasattr(self, "n_features_"):
            raise NotFittedError("KalmanSmoother instance is not fitted yet.")
        if X.shape[1] != self.n_features_:
            raise ValueError(
                f"Expected input with {self.n_features_} features, got {X.shape[1]}."
            )
        smoothed = np.empty_like(X, dtype=np.float64)
        for col in range(self.n_features_):
            smoothed[:, col] = self._smooth_series(X[:, col])
        return smoothed

    def _smooth_series(self, series: np.ndarray) -> np.ndarray:
        """
        Perform forward Kalman filter pass followed by RTS smoother.
        """
        n = len(series)
        # Allocate arrays
        x_pred = np.empty(n, dtype=np.float64)
        P_pred = np.empty(n, dtype=np.float64)
        x_filt = np.empty(n, dtype=np.float64)
        P_filt = np.empty(n, dtype=np.float64)

        # Initial state (use first observation)
        x_filt[0] = series[0]
        P_filt[0] = self.measurement_variance

        # Forward pass
        for t in range(1, n):
            # Predict
            x_pred[t] = x_filt[t - 1]  # A = I
            P_pred[t] = P_filt[t - 1] + self.process_variance  # Q

            # Update
            K = P_pred[t] / (P_pred[t] + self.measurement_variance)  # Kalman gain
            x_filt[t] = x_pred[t] + K * (series[t] - x_pred[t])
            P_filt[t] = (1 - K) * P_pred[t]

        # Backward RTS smoother
        x_smooth = np.empty(n, dtype=np.float64)
        P_smooth = np.empty(n, dtype=np.float64)
        x_smooth[-1] = x_filt[-1]
        P_smooth[-1] = P_filt[-1]

        for t in range(n - 2, -1, -1):
            C = P_filt[t] / (P_filt[t] + self.process_variance)  # Smoothing gain
            x_smooth[t] = x_filt[t] + C * (x_smooth[t + 1] - x_filt[t])
            P_smooth[t] = P_filt[t] + C ** 2 * (P_smooth[t + 1] - P_filt[t] - self.process_variance)

        return x_smooth

    @staticmethod
    def _validate_input(X: np.ndarray) -> np.ndarray:
        if not isinstance(X, np.ndarray):
            raise TypeError("Input must be a NumPy ndarray.")
        if X.ndim != 2:
            raise ValueError("Input must be a 2‑dimensional array (samples, features).")
        if np.isnan(X).any():
            raise ValueError("Input contains NaN values; please handle missing data before smoothing.")
        return X


def load_time_series(csv_path: str, time_column: Optional[str] = None) -> Tuple[np.ndarray, pd.Index]:
    """
    Load a CSV file containing a time‑series dataset.

    Parameters
    ----------
    csv_path : str
        Path to the CSV file.
    time_column : str, optional
        Name of the column containing timestamps. If provided, it will be used as index.

    Returns
    -------
    data : np.ndarray, shape (n_samples, n_features)
        Numeric data ready for the pipeline.
    index : pd.Index
        Index (timestamps) corresponding to rows; may be a RangeIndex if time_column is None.
    """
    if not isinstance(csv_path, str):
        raise TypeError("csv_path must be a string.")
    if not os.path.isfile(csv_path):
        raise FileNotFoundError(f"File not found: {csv_path}")

    df = pd.read_csv(csv_path)
    if df.empty:
        raise ValueError("CSV file is empty.")

    if time_column is not None:
        if time_column not in df.columns:
            raise ValueError(f"time_column '{time_column}' not found in CSV.")
        df.set_index(time_column, inplace=True)

    # Ensure all remaining columns are numeric
    numeric_df = df.select_dtypes(include=[np.number])
    if numeric_df.shape[1] == 0:
        raise ValueError("No numeric columns found for processing.")
    if numeric_df.isnull().any().any():
        raise ValueError("Numeric data contains missing values; please impute or drop them.")

    return numeric_df.values, numeric_df.index


class AnomalyInsightTrainer:
    """
    Trainer that builds a pipeline:
        1. Kalman smoothing
        2. PCA dimensionality reduction
        3. DBSCAN clustering
    It also computes silhouette scores for the resulting clusters.
    """

    def __init__(
        self,
        kalman_process_variance: float = 1e-3,
        kalman_measurement_variance: float = 1e-1,
        pca_components: int =