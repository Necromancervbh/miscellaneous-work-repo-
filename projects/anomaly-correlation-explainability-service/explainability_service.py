import os
import logging
from typing import List, Dict, Any

import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, conlist, validator
from sklearn.decomposition import PCA

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger(__name__)

# ----------------------------------------------------------------------
# Configuration
# ----------------------------------------------------------------------
FEATURE_VECTOR_PATH = os.getenv(
    "FEATURE_VECTOR_PATH", "feature_vectors.csv"
)  # CSV with anomaly_id and feature columns
PCA_COMPONENTS = int(os.getenv("PCA_COMPONENTS", "5"))
BAYESIAN_PRIOR_VARIANCE = float(os.getenv("BAYESIAN_PRIOR_VARIANCE", "1.0"))
BAYESIAN_LIKELIHOOD_VARIANCE = float(
    os.getenv("BAYESIAN_LIKELIHOOD_VARIANCE", "1.0")
)

# ----------------------------------------------------------------------
# Data Access Layer
# ----------------------------------------------------------------------
class FeatureStore:
    """
    Loads feature vectors from a CSV file into a pandas DataFrame.
    The CSV must contain a column named 'anomaly_id' and one column per feature.
    """

    def __init__(self, csv_path: str):
        if not os.path.isfile(csv_path):
            logger.error("Feature vector file not found: %s", csv_path)
            raise FileNotFoundError(f"Feature vector file not found: {csv_path}")
        self.df = pd.read_csv(csv_path)
        if "anomaly_id" not in self.df.columns:
            logger.error("CSV must contain 'anomaly_id' column")
            raise ValueError("CSV must contain 'anomaly_id' column")
        self.feature_names = [
            col for col in self.df.columns if col != "anomaly_id"
        ]
        logger.info(
            "Loaded %d feature vectors with %d features",
            len(self.df),
            len(self.feature_names),
        )

    def get_vectors(self, anomaly_ids: List[int]) -> pd.DataFrame:
        """
        Returns a DataFrame filtered by the provided anomaly IDs.
        Raises HTTPException if any ID is missing.
        """
        subset = self.df[self.df["anomaly_id"].isin(anomaly_ids)]
        missing = set(anomaly_ids) - set(subset["anomaly_id"].tolist())
        if missing:
            logger.warning("Missing feature vectors for IDs: %s", missing)
            raise HTTPException(
                status_code=404,
                detail=f"Feature vectors not found for anomaly IDs: {sorted(missing)}",
            )
        # Preserve order of input IDs
        subset = subset.set_index("anomaly_id").loc[anomaly_ids].reset_index()
        return subset


# Initialize the feature store at module import
feature_store = FeatureStore(FEATURE_VECTOR_PATH)

# ----------------------------------------------------------------------
# Request / Response Models
# ----------------------------------------------------------------------
class ExplainRequest(BaseModel):
    anomaly_ids: conlist(int, min_items=1)

    @validator("anomaly_ids")
    def unique_ids(cls, v):
        if len(set(v)) != len(v):
            raise ValueError("anomaly_ids must be unique")
        return v


class ExplainResponse(BaseModel):
    anomaly_ids: List[int]
    feature_importance: Dict[str, float]


# ----------------------------------------------------------------------
# Core Logic
# ----------------------------------------------------------------------
def apply_pca(
    vectors: np.ndarray, n_components: int = PCA_COMPONENTS
) -> PCA:
    """
    Fits PCA on the provided vectors.

    Parameters
    ----------
    vectors : np.ndarray
        Matrix of shape (n_samples, n_features).
    n_components : int
        Number of principal components to retain.

    Returns
    -------
    pca : sklearn.decomposition.PCA
        Fitted PCA object.
    """
    if n_components <= 0 or n_components > vectors.shape[1]:
        raise ValueError(
            "n_components must be >0 and <= number of features"
        )
    pca = PCA(n_components=n_components, svd_solver="full")
    pca.fit(vectors)
    logger.debug(
        "PCA fitted: explained variance ratio sum = %.4f",
        np.sum(pca.explained_variance_ratio_),
    )
    return pca


def bayesian_feature_importance(
    pca: PCA,
    prior_variance: float = BAYESIAN_PRIOR_VARIANCE,
    likelihood_variance: float = BAYESIAN_LIKELIHOOD_VARIANCE,
) -> np.ndarray:
    """
    Computes posterior mean importance scores for original features
    using a conjugate Normal-Normal Bayesian model.

    Let w be the loading vector for a feature across components.
    Prior: w ~ N(0, prior_variance * I)
    Likelihood: observed loadings ~ N(w, likelihood_variance * I)

    Posterior mean:  (likelihood_variance * 0 + prior_variance * observed) /
                    (prior_variance + likelihood_variance)

    Since prior mean is zero, posterior mean simplifies to:
        posterior_mean = (prior_variance / (prior_variance + likelihood_variance)) * observed

    We weight each component by its explained variance ratio to reflect importance.

    Returns
    -------
    importance_scores : np.ndarray
        Array of shape (n_features,) with posterior importance for each feature.
    """
    # Observed loadings scaled by explained variance
    # Shape: (n_features, n_components)
    loadings = pca.components_.T * np.sqrt(pca.explained_variance_)
    # Compute weighted sum across components
    weighted_loadings = np.dot(
        loadings, pca.explained_variance_ratio_
    )  # shape (n_features,)

    # Apply Bayesian shrinkage
    shrinkage_factor = prior_variance / (prior_variance + likelihood_variance)
    posterior_mean = shrinkage_factor * weighted_loadings

    # Take absolute value to represent magnitude of importance
    importance = np.abs(posterior_mean)

    # Normalize to sum to 1 for interpretability
    if importance.sum() > 0:
        importance /= importance.sum()
    else:
        logger.warning("All importance scores are zero after Bayesian update")
    return importance


def compute_explanation(anomaly_ids: List[int]) -> ExplainResponse:
    """
    Orchestrates fetching vectors, PCA reduction, Bayesian inference,
    and formats the explanation response.
    """
    df_vectors = feature_store.get_vectors(anomaly_ids)