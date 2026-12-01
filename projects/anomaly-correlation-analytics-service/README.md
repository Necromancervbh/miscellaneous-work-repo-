# Anomaly Correlation Analytics Service
**Category:** Data Science  
**Stack:** Python / FastAPI  

Aggregates and visualizes correlation metrics across multiple models, providing a unified API for downstream monitoring, reporting, and decision‑making.

---

## Overview
The Anomaly Correlation Analytics Service (ACAS) centralises correlation calculations from heterogeneous anomaly detection models (e.g., statistical, ML, deep‑learning). It:

- **Collects** model‑specific anomaly scores in real‑time or batch mode.  
- **Computes** pairwise correlation metrics (Pearson, Spearman, Kendall, mutual information).  
- **Exposes** results via a FastAPI REST endpoint for dashboards or automated alerts.  
- **Visualises** heatmaps and time‑series plots using Plotly, optionally served as static assets.

Designed for scalability, ACAS can be containerised, horizontally scaled behind a load‑balancer, and integrated with existing observability stacks (Prometheus, Grafana, ELK).

---

## Theory / Architecture

### 1. Data Ingestion
| Component | Responsibility |
|-----------|----------------|
| **Collector API** (`/ingest`) | Accepts JSON payloads: `{model_id, timestamp, anomaly_score}`. Supports bulk upload. |
| **Message Queue (optional)** | Decouples ingestion from processing (e.g., RabbitMQ, Kafka). |
| **Persistence Layer** | Stores raw scores in PostgreSQL (time‑series extension) or InfluxDB for high‑frequency data. |

### 2. Correlation Engine
1. **Windowing** – Scores are grouped into configurable time windows (e.g., 5 min, 1 h).  
2. **Normalization** – Scores are z‑scored per model to mitigate scale differences.  
3. **Metric Computation** – For each window, the engine computes:
   - Pearson \(r\) (linear correlation)  
   - Spearman \(\rho\) (rank correlation)  
   - Kendall \(\tau\) (ordinal correlation)  
   - Mutual Information (non‑linear dependence)  

   Computations are vectorised with NumPy / SciPy and parallelised using `concurrent.futures`.

### 3. API Layer (FastAPI)
- **`GET /correlation?window=10m&metrics=pearson,spearman`** – Returns a JSON matrix of pairwise correlations.  
- **`GET /visualization?window=1h`** – Serves an interactive Plotly heatmap (HTML).  

Authentication is optional (OAuth2 JWT) and can be toggled via environment variables.

### 4. Visualization Service
- Generates Plotly figures on‑the‑fly or caches them in Redis for repeated requests.  
- Supports export to PNG/SVG for embedding in reports.

### 5. Deployment Diagram
```
┌─────────────┐   HTTP   ┌───────────────┐   SQL   ┌─────────────────┐
│  Client UI  │◀───────▶│   FastAPI     │◀──────▶│ PostgreSQL/TSDB │
│ (Grafana…)  │         │   Service     │         │   (raw scores) │
└─────────────┘         └─────▲─────▲───┘         └─────────────────┘
                              │     │
                         RabbitMQ   │
                              │     │
                         ┌────▼─────▼─────┐
                         │ Correlation    │
                         │ Engine (worker)│
                         └─────────────────┘
```

---

## Quickstart

### Prerequisites
- Python 3.10+  
- PostgreSQL (or InfluxDB) instance  
- (Optional) Docker & Docker‑Compose for containerised run  

### Installation
```bash
# Clone the repository
git clone https://github.com/yourorg/anomaly-correlation-analytics.git
cd anomaly-correlation-analytics

# Create a virtual environment
python -m venv .venv
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt
```

### Configuration
Create a `.env` file (or export variables) with at least:
```dotenv
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_DB=ac_analytics
POSTGRES_USER=ac_user
POSTGRES_PASSWORD=secret
API_KEY=supersecretkey   # optional, for simple token auth
```

### Run the service
```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

The API will be reachable at `http://localhost:8000`.

### Example: Ingesting scores & querying correlations
```python
import requests
import numpy as np
import time

BASE_URL = "http://localhost:8000"

# 1️⃣ Ingest synthetic scores for three models
models = ["model_A", "model_B", "model_C"]
now = int(time.time())

payload =