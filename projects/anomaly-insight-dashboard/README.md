# Anomaly Insight Dashboard API

**Category:** Full-Stack  
**Stack:** TypeScript / Node.js  
**Description:** A unified API that powers analytics, model training, and explanation services for anomaly detection dashboards.

---

## Overview

The **Anomaly Insight Dashboard API** provides a single, cohesive interface for:

- **Real‑time analytics** – ingest streams of events, compute anomaly scores, and retrieve aggregated insights.
- **Model training** – trigger supervised or unsupervised training pipelines, version models, and monitor training health.
- **Explainability** – generate feature‑level explanations (e.g., SHAP, LIME) for detected anomalies, enabling users to understand *why* something is flagged.

Designed for modern TypeScript/Node.js ecosystems, the API follows RESTful conventions, supports OpenAPI documentation out‑of‑the‑box, and can be deployed as a standalone microservice or embedded within larger platforms.

---

## Theory / Architecture

### Core Concepts

| Component | Responsibility |
|-----------|----------------|
| **Ingestion Service** | Accepts raw events (`POST /events`) and persists them to a time‑series store (e.g., InfluxDB, PostgreSQL). |
| **Scoring Engine** | Applies a configurable anomaly detection algorithm (Isolation Forest, Prophet, custom NN) to incoming data, emitting scores and alerts. |
| **Training Orchestrator** | Manages training jobs (Docker/K8s jobs or local processes), tracks model versions, and updates the Scoring Engine atomically. |
| **Explainability Layer** | Wraps model‑specific explainers (SHAP, LIME) and returns per‑event explanations (`GET /explanations/:id`). |
| **API Gateway** | Central Express router exposing unified endpoints, handling authentication, rate‑limiting, and request validation (via `zod`). |
| **Observability Stack** | Metrics (Prometheus), logs (Winston), and traces (OpenTelemetry) for end‑to‑end visibility. |

### Data Flow

1. **Event Ingestion** – Client posts a batch of events → Ingestion Service writes to DB and forwards to Scoring Engine.
2. **Scoring** – Engine computes anomaly score → Stores result & optionally triggers an alert webhook.
3. **Training** – Periodic or on‑demand training job reads historic data → Produces a new model artifact → Orchestrator swaps model in Scoring Engine.
4. **Explanation** – When a UI requests an explanation for an anomaly, the Explainability Layer loads the active model and generates feature contributions.

### Technology Stack

- **Runtime:** Node.js ≥ 18, TypeScript ≥ 5
- **Web Framework:** Express + `express-openapi-validator`
- **Database:** PostgreSQL (JSONB for flexible event schema) + optional time‑series DB
- **Model Serving:** `onnxruntime-node` or native TensorFlow.js for inference
- **Training:** Python scripts invoked via `child_process` or containerized jobs
- **Auth:** JWT (RS256) with role‑based access control
- **Docs:** OpenAPI 3.1 generated via `tsoa` → Swagger UI
- **Testing:** Jest + SuperTest, with contract tests against the OpenAPI spec

---

## Quickstart

### Prerequisites

- Node.js ≥ 18
- Docker (for local DB & optional training container)
- `npm` or `pnpm`

### Installation

```bash
# Clone the repo
git clone https://github.com/yourorg/anomaly-insight-dashboard-api.git
cd anomaly-insight-dashboard-api

# Install dependencies
npm ci   # or pnpm install

# Set up environment variables (example .env)
cp .env.example .env
# Edit .env to match your local configuration (DB credentials, JWT secret, etc.)

# Start supporting services (PostgreSQL, optional Redis)
docker compose up -d db redis

# Run database migrations
npm run db:migrate

# Start the API server
npm run dev
```

The API will be reachable at `http://localhost:3000/api/v1`.

### Example: Ingest events and fetch an anomaly score

```ts
import axios from 'axios';

// 1️⃣ Ingest a batch of events
await axios.post('http://localhost:3000/api/v1/events', {
  source: 'sensor-42',
  timestamp: new Date().toISOString(),
  payload: {
    temperature: 78.5,
    vibration: 0.03,
    pressure: 101.2,
  },
});

// 2️⃣ Query the latest anomaly scores for that source
const { data: scores } = await axios.get(
  'http://localhost:3000/api/v1/analytics/scores',
  { params: { source: 'sensor-42', limit: 10 } }
);

console.log('Recent anomaly scores:', scores);
```

### Trigger a training job (optional)

```bash
curl -X POST http://localhost:3000/api/v1/training \
  -H "Authorization: Bearer <YOUR_JWT>" \
  -H "Content-Type: application/json" \