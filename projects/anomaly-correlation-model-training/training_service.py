import os
import io
import json
import logging
import traceback
from datetime import datetime
from typing import List, Optional

import boto3
import botocore
import torch
import torch.nn as nn
import torch.optim as optim
from fastapi import FastAPI, BackgroundTasks, HTTPException, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, validator
from prometheus_client import Counter, Histogram, make_asgi_app

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ---------------------------- Prometheus Metrics ----------------------------
TRAINING_REQUESTS_TOTAL = Counter(
    "training_requests_total",
    "Total number of training requests received",
    ["status"]
)

TRAINING_DURATION_SECONDS = Histogram(
    "training_duration_seconds",
    "Duration of model training in seconds",
    buckets=(5, 10, 30, 60, 120, 300, 600, 1800, 3600)
)

# ---------------------------- FastAPI App ----------------------------
app = FastAPI(title="Anomaly Correlation Model Training Service")
app.mount("/metrics", make_asgi_app())

# ---------------------------- Configuration ----------------------------
S3_BUCKET = os.getenv("S3_BUCKET")
if not S3_BUCKET:
    raise RuntimeError("Environment variable S3_BUCKET must be set")

S3_REGION = os.getenv("S3_REGION", "us-east-1")
S3_ENDPOINT_URL = os.getenv("S3_ENDPOINT_URL")  # Optional custom endpoint (e.g., MinIO)

s3_client = boto3.client(
    "s3",
    region_name=S3_REGION,
    endpoint_url=S3_ENDPOINT_URL,
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY")
)

# ---------------------------- Request Model ----------------------------
class TrainingRequest(BaseModel):
    dataset_s3_key: str = Field(..., description="S3 key (path) to the training dataset CSV")
    model_s3_key: str = Field(..., description="S3 key (path) where the trained model will be stored")
    epochs: int = Field(10, ge=1, le=1000, description="Number of training epochs")
    learning_rate: float = Field(0.01, gt=0.0, lt=1.0, description="Learning rate for optimizer")
    feature_columns: List[str] = Field(..., description="List of column names to be used as features")
    target_column: str = Field(..., description="Column name of the target variable")

    @validator("dataset_s3_key", "model_s3_key")
    def no_leading_slash(cls, v):
        if v.startswith("/"):
            raise ValueError("S3 key must not start with a leading slash")
        return v

# ---------------------------- Helper Functions ----------------------------
def download_dataset(s3_key: str) -> torch.Tensor:
    """
    Downloads a CSV dataset from S3 and returns a tensor of shape (N, D).
    Assumes the CSV has a header row.
    """
    try:
        response = s3_client.get_object(Bucket=S3_BUCKET, Key=s3_key)
        csv_bytes = response["Body"].read()
        csv_str = csv_bytes.decode("utf-8")
        lines = csv_str.strip().split("\n")
        header = lines[0].split(",")
        data = [list(map(float, line.split(","))) for line in lines[1:] if line]
        tensor = torch.tensor(data, dtype=torch.float32)
        return tensor, header
    except botocore.exceptions.ClientError as e:
        logger.error(f"S3 download error for key {s3_key}: {e}")
        raise HTTPException(status_code=404, detail=f"Dataset not found at s3://{S3_BUCKET}/{s3_key}")

def extract_features_and_target(
    data_tensor: torch.Tensor,
    header: List[str],
    feature_cols: List[str],
    target_col: str
) -> (torch.Tensor, torch.Tensor):
    """
    Splits the tensor into feature matrix X and target vector y based on column names.
    """
    col_to_idx = {name: idx for idx, name in enumerate(header)}
    missing = set(feature_cols + [target_col]) - set(col_to_idx.keys())
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Columns not found in dataset: {', '.join(missing)}"
        )
    feature_indices = [col_to_idx[col] for col in feature_cols]
    target_index = col_to_idx[target_col]

    X = data_tensor[:, feature_indices]
    y = data_tensor[:, target_index].unsqueeze(1)  # make it (N,1)
    return X, y

class BayesianLinearRegression(nn.Module):
    """
    Simple Bayesian Linear Regression using variational inference.
    The weight posterior is modeled as a Normal distribution with learnable mean and log-variance.
    """
    def __init__(self, in_features: int):
        super().__init__()
        # Mean of weight posterior
        self.weight_mu = nn.Parameter(torch.randn(in_features, 1))
        # Log variance of weight posterior (to ensure positivity)
        self.weight_logvar = nn.Parameter(torch.full((in_features, 1), -5.0))
        # Bias term (deterministic for simplicity)
        self.bias = nn.Parameter(torch.zeros(1))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # Sample weights using reparameterization trick
        epsilon = torch.randn_like(self.weight_mu)
        weight_std = torch.exp(0.5 * self.weight_logvar)
        weight = self.weight_mu + weight_std * epsilon
        return x @ weight + self.bias

def elbo_loss(model: BayesianLinearRegression, x: torch.Tensor, y: torch.Tensor, prior_std: float = 1.0) -> torch.Tensor:
    """
    Evidence Lower Bound (ELBO) loss = Negative Log Likelihood + KL divergence.
    - NLL assumes Gaussian likelihood with fixed variance = 1.0.
    - KL divergence between posterior N(mu, sigma^2) and prior N(0, prior_std^2).
    """
    # Negative log likelihood (Gaussian with unit variance)
    preds = model(x)
    nll = 0.5 * torch.mean((y - preds) ** 2) + 0.5 * torch.log(torch.tensor(2 * torch.pi))

    # KL divergence for each weight dimension
    weight_mu = model.weight_mu
    weight_logvar = model.weight_logvar
    weight_var = torch.exp(weight_logvar)

    kl = 0.5 * torch.sum(
        (weight_var + weight_mu ** 2) / (prior_std ** 2) - 1 - weight_logvar + 2 * torch.log(torch.tensor(prior_std))
    )
    kl = kl / x.shape[0]  # normalize by batch size

    return nll + kl

def train_bayesian_model(
    X: torch.Tensor,
    y: torch.Tensor,
    epochs: int,
    lr: float
) -> BayesianLinearRegression:
    """
    Trains BayesianLinearRegression using stochastic gradient descent.
    """
    model = BayesianLinearRegression(in_features=X.shape[1])
    optimizer = optim.Adam(model.parameters(), lr=lr)

    model.train()
    for epoch in range(epochs):
        optimizer.zero_grad()
        loss = elbo_loss(model, X, y)
        loss.backward()
        optimizer.step()
        if (epoch