# Anomaly Insight Analytics Service

**Category:** Data Science  
**Stack:** TypeScript / Node.js / Python  

Aggregates model outputs, runs PCA & Bayesian scoring, and exposes a REST API for real‑time anomaly insight.

---

## Overview

The **Anomaly Insight Analytics Service** is a hybrid TypeScript‑Node.js/Python backend that:

- **Collects** model predictions and feature vectors from multiple upstream services.
- **Normalizes** and **aggregates** the data into a unified time‑series store.
- **Runs** Principal Component Analysis (PCA) to reduce dimensionality and capture the dominant variance in the data.
- **Applies** a Bayesian scoring engine to compute probabilistic anomaly scores for each observation.
- **Exposes** a clean RESTful API (`/insights`, `/scores`, `/pca`) for downstream applications to query anomaly insights in real time.

Designed for scalability, the service can be containerized and horizontally scaled behind a load balancer. All heavy numerical work is delegated to Python (NumPy, SciPy, scikit‑learn) while orchestration, API handling, and data ingestion are managed in TypeScript/Node.js.

---

## Theory & Architecture

### 1. Data Flow

```mermaid
flowchart TD
    A[Upstream Models] -->|JSON payloads| B[Node.js Ingestion Service]
    B --> C[Redis Stream Buffer]
    C --> D[Python Worker Pool]
    D -->|PCA Transform| E[Feature Store (PostgreSQL)]
    D -->|Bayesian Scores| F[Score Store (MongoDB)]
    E & F --> G[REST API (Express)]
    G --> H[Clients / Dashboards]
```

- **Ingestion Service (TS)**: Validates incoming JSON, enriches timestamps, and pushes raw vectors to a Redis stream.
- **Worker Pool (Python)**: Pulls batches, performs:
  - **Standardization** (zero‑mean, unit‑variance).
  - **PCA** (incremental fit using `sklearn.decomposition.IncrementalPCA`).
  - **Bayesian Scoring** (Gaussian mixture model + posterior probability).
- **Persistence**: Reduced components go to PostgreSQL for historical queries; raw scores go to MongoDB for flexible retrieval.
- **API Layer (TS)**: Serves cached results, supports pagination, and provides health endpoints.

### 2. Principal Component Analysis (PCA)

- **Goal**: Reduce `d` original dimensions to `k` principal components (`k << d`) while preserving >95 % variance.
- **Method**: Incremental PCA updates the covariance matrix on each batch, avoiding full recomputation.
- **Complexity**:  
  - **Time** per batch: `O(b * d * k)` where `b` is batch size.  
  - **Space**: `O(d * k)` for component matrix + `O(d)` for mean/variance vectors.

### 3. Bayesian Scoring

- **Model**: Gaussian Mixture Model (GMM) with `m` components fitted on the PCA‑transformed data.
- **Score**: Posterior probability that a new observation belongs to the “normal” mixture component(s). Low posterior ⇒ high anomaly score.
- **Complexity**:  
  - **Training**: `O(n * d * m * I)` where `I` is EM iterations.  
  - **Inference**: `O(k * m)` per observation (k‑dimensional PCA space).

### 4. API Contract (excerpt)

| Method | Path               | Query Params                | Description                              |
|--------|--------------------|-----------------------------|------------------------------------------|
| GET    | `/insights`        | `start`, `end`, `limit`     | Paginated list of anomaly insights.      |
| GET    | `/scores/:id`      | —                           | Detailed Bayesian score for a record.    |
| GET    | `/pca`             | `components=5`              | Returns current PCA loading matrix.      |
| POST   | `/ingest`          | —                           | Internal endpoint for model payloads.    |

---

## Quickstart

### Prerequisites

- **Node.js** ≥ 18
- **Python** ≥ 3.9
- **Docker** (optional, for containerized dev)
- **Redis**, **PostgreSQL**, **MongoDB** (local or remote)

### 1. Clone & Install

```bash
git clone https://github.com/yourorg/anomaly-insight-analytics.git
cd anomaly-insight-analytics

# Install Node.js dependencies
npm ci

# Create a Python virtual environment and install packages
python -m venv .venv
source .venv/bin/activate
pip install -r python/requirements.txt
```

### 2. Configure Environment

Create a `.env` file at the project root:

```dotenv
# Node.js
PORT=8080
REDIS_URL=redis://localhost:6379
POSTGRES_URL