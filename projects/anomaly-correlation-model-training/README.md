# Anomaly Correlation Model Training Service
**Category:** Data Science  
**Stack:** Python • FastAPI • PyTorch  

A lightweight service that ingests pipeline data, trains anomaly‑detection models, and version‑controls them for reproducible deployment.

---  

## Overview
The **Anomaly Correlation Model Training Service** (ACMTS) automates the end‑to‑end workflow for building correlation‑based anomaly detectors:

1. **Data Ingestion** – Accepts time‑series or multivariate sensor streams via a FastAPI endpoint.  
2. **Feature Engineering** – Generates statistical and correlation features on‑the‑fly.  
3. **Model Training** – Utilises PyTorch to train a lightweight auto‑encoder / graph‑based model that learns normal behavior.  
4. **Version Control** – Persists trained weights, hyper‑parameters, and metadata in a configurable model registry (local filesystem or S3).  
5. **Serving Hook** – Exposes a simple API to retrieve the latest model version for downstream inference services.

The service is container‑ready, CI/CD‑friendly, and designed to be extensible for custom loss functions or alternative model architectures.

---  

## Theory / Architecture  

### 1. Data Flow
```
[Client] → POST /train → FastAPI Router
    │
    ├─► Validation (pydantic)
    ├─► Pre‑processing (nan handling, scaling)
    ├─► Feature Builder (correlation matrix, rolling stats)
    └─► PyTorch Trainer
          │
          ├─► Model (Encoder‑Decoder or GNN)
          ├─► Loss (reconstruction + correlation regularizer)
          └─► Optimizer (AdamW)
```

### 2. Model Architecture
- **Encoder**: 2‑3 linear layers with ReLU, projecting input `d`‑dimensional features to a latent space `z`.  
- **Decoder**: Mirrors the encoder to reconstruct the original feature vector.  
- **Correlation Regularizer**: Encourages the latent representation to preserve pairwise Pearson correlations of the input, improving detection of multivariate anomalies.  

Mathematically:  

\[
\mathcal{L} = \underbrace{\|x - \hat{x}\|_2^2}_{\text{Reconstruction}} +
\lambda \underbrace{\| \mathbf{C}_x - \mathbf{C}_{\hat{x}} \|_F^2}_{\text{Correlation loss}}
\]

where \(\mathbf{C}_x\) is the correlation matrix of the input batch and \(\lambda\) is a tunable weight.

### 3. Versioning
Each training run creates a **ModelVersion** object:

| Field            | Description                                 |
|------------------|---------------------------------------------|
| `model_id`       | UUID of the model family                     |
| `version`        | Incremental integer (e.g., `v3`)            |
| `created_at`     | Timestamp of training completion             |
| `hyperparams`    | JSON blob of learning‑rate, epochs, etc.    |
| `metrics`        | Validation loss, AUC, etc.                  |
| `artifact_path`  | Path to serialized `state_dict` (`.pt`)     |

The registry can be swapped via a simple `ModelStore` interface (local FS, S3, Azure Blob, etc.).

---  

## Quickstart  

### Prerequisites
```bash
python >=3.9
pip install fastapi[all] torch torchvision
```

### Running the Service
```bash
# Clone the repo
git clone https://github.com/yourorg/acmts.git
cd acmts

# Install dependencies
pip install -r requirements.txt

# Start the API (Uvicorn)
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### Training a Model via API
```python
import requests
import pandas as pd
import json

# Example synthetic data
df = pd.DataFrame({
    "sensor_1": pd.np.random.randn(1000),
    "sensor_2": pd.np.random.randn(1000) * 0.5 + 0.2,
    "sensor_3": pd.np.random.randn(1000) * 2.0,
})

payload = {
    "model_name": "pipeline_anomaly_v1",
    "hyperparams": {
        "lr": 1e-3,
        "epochs": 30,
        "batch_size": 64,
        "lambda_corr": 0.1
    },
    "metadata": {"project": "oil_gas_pipeline"}
}

files = {
    "data_file": ("pipeline.csv", df.to_csv(index=False), "text/csv")
}

response = requests.post(
    "http://localhost:8000/train",
    data={"payload": json.dumps(payload)},
    files=files
)

print("Status:", response.status_code)
print("Response:", response.json())
```

**