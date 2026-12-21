# Anomaly Insight End-to-End Pipeline
**Category:** Data Science  
**Stack:** TypeScript / Node.js / Python  

Orchestrates smoothing, clustering, forecasting, and alerts for anomaly data.

---

## Overview
The **Anomaly Insight End-to-End Pipeline** is a modular, language‑agnostic framework that ingests raw time‑series data, applies statistical smoothing, discovers anomalous patterns via clustering, generates forecasts, and triggers alerts when deviations exceed configurable thresholds.  

Key goals:

- **Scalability:** Designed to run on a single machine or scale out via Docker/Kubernetes.  
- **Extensibility:** Plug‑in new smoothing, clustering, or forecasting algorithms without touching the orchestration layer.  
- **Observability:** Built‑in logging, metrics, and alerting hooks (Slack, PagerDuty, email).  

Typical use‑cases include IoT sensor monitoring, financial fraud detection, and infrastructure health checks.

---

## Theory / Architecture
```
+-------------------+      +-------------------+      +-------------------+
|   Data Ingestion  | ---> |   Pre‑Processing  | ---> |   Smoothing Layer |
+-------------------+      +-------------------+      +-------------------+
                                 |                         |
                                 v                         v
                         +-------------------+   +-------------------+
                         |   Feature Engine |   |   Clustering Core |
                         +-------------------+   +-------------------+
                                 |                         |
                                 v                         v
                         +-------------------+   +-------------------+
                         |   Forecasting    | --->|   Alert Engine    |
                         +-------------------+   +-------------------+
                                 |
                                 v
                         +-------------------+
                         |   Persistence /   |
                         |   Visualization   |
                         +-------------------+
```

### Core Components
| Component | Language | Description |
|-----------|----------|-------------|
| **Orchestrator** | TypeScript (Node.js) | Manages workflow DAG, schedules jobs, and handles retries. |
| **Smoothing Service** | Python | Implements exponential moving average, LOESS, and Kalman filters. |
| **Clustering Service** | Python | Provides DBSCAN, HDBSCAN, and K‑Means wrappers with distance‑metric selection. |
| **Forecasting Service** | Python | Offers ARIMA, Prophet, and LSTM‑based predictors. |
| **Alert Engine** | TypeScript | Evaluates forecast residuals against dynamic thresholds and dispatches notifications. |
| **API Gateway** | TypeScript | Exposes REST/GraphQL endpoints for data ingestion and result retrieval. |
| **Storage** | Any (PostgreSQL, InfluxDB, S3) | Persists raw data, processed features, model artifacts, and alerts. |

### Data Flow
1. **Ingestion** – JSON/CSV payloads posted to `/ingest`.  
2. **Pre‑Processing** – Validation, time‑zone normalization, missing‑value imputation.  
3. **Smoothing** – Reduces noise while preserving trend.  
4. **Feature Engineering** – Derives lag features, rolling statistics, and seasonality flags.  
5. **Clustering** – Groups similar behavior; outliers become candidate anomalies.  
6. **Forecasting** – Generates point forecasts and confidence intervals.  
7. **Alerting** – If observed value > forecast + k·σ, an alert is emitted.  

All services communicate via **gRPC** (Python ↔ Node) or **HTTP** for external clients.

---

## Quickstart
### Prerequisites
- Node.js ≥ 18  
- Python ≥ 3.9 (with `pip`)  
- Docker (optional, for containerised deployment)  

### 1️⃣ Clone the repository
```bash
git clone https://github.com/yourorg/anomaly-insight-pipeline.git
cd anomaly-insight-pipeline
```

### 2️⃣ Install dependencies
```bash
# Node side
npm ci

# Python side (virtualenv recommended)
python -m venv .venv
source .venv/bin/activate
pip install -r python/requirements.txt
```

### 3️⃣ Start the services (local mode)
```bash
# In one terminal – orchestrator & API gateway
npm run dev

# In another terminal – Python micro‑services
cd python
python -m src.smoothing_service &
python -m src.clustering_service &
python -m src.forecasting_service &
```

### 4️⃣ Send a sample payload
```bash
curl -X POST http://localhost:3000/ingest \
  -H "Content-Type: application/json" \
  -d '{
        "sensor_id": "temp_01",
        "timestamp": "2026-12-20T12:00:00Z",
        "value": 23.7
      }'
```

You should see log entries similar to:
```
[Orchestrator] Received data for sensor temp_01
[Smoothing] Applied LOESS – output saved
[Clustering] Assigned to cluster 3
[Forecasting] Next‑hour forecast: 24.