# Anomaly Insight ML Pipeline
**Category:** Data Science  
**Stack:** TypeScript / Node.js  

An end‑to‑end pipeline that orchestrates data ingestion, preprocessing, feature engineering, model training, and serving for anomaly detection use‑cases. Designed for scalability, reproducibility, and easy integration into existing Node.js ecosystems.

---

## Overview
The **Anomaly Insight ML Pipeline** provides a modular, type‑safe framework for building production‑grade anomaly detection systems:

- **Data Ingestion** – Connectors for streaming (Kafka, Kinesis) and batch (CSV, Parquet, databases).  
- **Preprocessing & Feature Engineering** – Configurable transforms, outlier handling, scaling, and time‑series windowing.  
- **Model Training & Evaluation** – Supports classic statistical models (ARIMA, Isolation Forest) and deep learning (LSTM, AutoEncoder) via TensorFlow.js.  
- **Model Serving** – Lightweight HTTP/WS endpoint exposing inference with built‑in request validation and logging.  
- **Observability** – Prometheus metrics, structured logs, and optional Grafana dashboards.

All components are written in **TypeScript**, leveraging Node.js async patterns for high throughput and easy deployment with Docker or serverless platforms.

---

## Theory / Architecture
```
┌─────────────────────┐
│   Data Sources       │
│ (Kafka, S3, DB…)    │
└───────┬─────────────┘
        │
        ▼
┌─────────────────────┐
│  Ingestion Service   │   ←  Pull / Push adapters
└───────┬─────────────┘
        │
        ▼
┌─────────────────────┐
│  Preprocessing Layer │
│  • Cleaning          │
│  • Normalization     │
│  • Feature windows  │
└───────┬─────────────┘
        │
        ▼
┌─────────────────────┐
│  Training Engine     │   ←  TensorFlow.js / sklearn‑js
│  • Hyper‑param search│
│  • Model registry    │
└───────┬─────────────┘
        │
        ▼
┌─────────────────────┐
│  Model Store (S3)    │
└───────┬─────────────┘
        │
        ▼
┌─────────────────────┐
│  Serving API         │   ←  Express + Fastify
│  • /predict endpoint │
│  • Batch inference   │
└───────┬─────────────┘
        │
        ▼
┌─────────────────────┐
│  Monitoring & Logs  │
│  (Prometheus, Loki) │
└─────────────────────┘
```

### Key Design Decisions
| Decision | Reasoning |
|----------|-----------|
| **TypeScript** | Compile‑time safety for data schemas and model contracts. |
| **Node.js async streams** | Enables back‑pressure handling for high‑volume ingestion. |
| **TensorFlow.js** | Allows training/inference without leaving the JavaScript runtime. |
| **Docker‑first** | Guarantees reproducible environments across dev, CI, and prod. |
| **Plugin‑based connectors** | Easy to add new sources or transforms without touching core logic. |

---

## Quickstart
### Prerequisites
- Node.js **≥ 18**  
- Docker (optional, for containerised run)  
- `npm` or `yarn`

### 1. Clone & Install
```bash
git clone https://github.com/yourorg/anomaly-insight-ml-pipeline.git
cd anomaly-insight-ml-pipeline
npm install
```

### 2. Configure a simple CSV ingestion (example `config.yaml`)
```yaml
ingestion:
  type: csv
  path: ./data/sensor_readings.csv
  delimiter: ","
preprocess:
  steps:
    - type: fill_missing
      strategy: mean
    - type: zscore_normalize
model:
  type: isolation_forest
  params:
    n_estimators: 100
    contamination: 0.02
serve:
  port: 8080
```

### 3. Run the pipeline locally
```bash
npm run pipeline -- --config ./config.yaml
```

The command will:
1. Load the CSV file,
2. Apply preprocessing,
3. Train an Isolation Forest model,
4. Store the artifact under `artifacts/`,
5. Start the HTTP inference server on `http://localhost:8080`.

### 4. Make a prediction request
```bash
curl -X POST http://localhost:8080/predict \
  -H "Content-Type: application/json" \
  -d '{"features": [0.12, 0.87, 0.45, 0.33]}'
```

**Response