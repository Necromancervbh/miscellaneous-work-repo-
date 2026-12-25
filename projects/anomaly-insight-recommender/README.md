# Anomaly Insight Recommendation Engine

**Category:** Data Science  
**Stack:** TypeScript / Node.js  
**Description:** Suggests remediation actions for detected anomalies.

---

## Overview

The **Anomaly Insight Recommendation Engine** is a lightweight, extensible service that turns raw anomaly detections into actionable remediation suggestions. It ingests anomaly events (e.g., from monitoring pipelines, fraud detectors, or IoT sensors), enriches them with contextual metadata, applies a rule‑based and machine‑learning hybrid model, and returns a ranked list of recommended actions.

Key benefits:

- **Rapid triage** – reduces mean time to resolution (MTTR) by surfacing the most likely fix first.  
- **Extensible knowledge base** – plug‑in new domain‑specific rules or train custom models without touching core logic.  
- **Type‑safe API** – full TypeScript typings ensure compile‑time safety for both input payloads and recommendation outputs.  
- **Deployable anywhere** – runs as a plain Node.js service, Docker container, or serverless function.

---

## Theory / Architecture

### 1. Data Flow

```
[ Anomaly Source ] ──►  (JSON payload)  ──►  Engine API  ──►  Recommendation Service
                                                            │
                                                            ▼
                                                [ Recommendation Store ]
```

1. **Ingestion** – Anomaly events are posted to the `/recommend` endpoint as JSON.  
2. **Normalization** – The payload is validated against `AnomalyEvent` schema (using `zod`/`io-ts`).  
3. **Context Enrichment** – External services (metadata DB, feature store) are queried to attach additional attributes (e.g., asset hierarchy, recent change logs).  
4. **Scoring Engine** –  
   - **Rule Layer** – Deterministic heuristics (e.g., “if CPU > 90% for >5 min → restart instance”).  
   - **ML Layer** – Gradient‑boosted trees (trained on historic anomalies & resolutions) produce a probability score for each candidate action.  
5. **Ranking & Filtering** – Actions are sorted by combined score, de‑duplicated, and filtered by policy constraints (e.g., cost, SLA).  
6. **Response** – A `RecommendationResponse` containing ranked actions and confidence metrics is returned.

### 2. Core Modules

| Module | Responsibility | Key Types |
|--------|----------------|-----------|
| `api` | Express/Koa HTTP layer, request validation | `AnomalyEvent`, `RecommendationResponse` |
| `enricher` | Fetches contextual data, caches results | `EnrichedEvent` |
| `rulesEngine` | Executes deterministic rule set | `Rule`, `RuleResult` |
| `mlEngine` | Loads pre‑trained model (`.json` or `ONNX`) and scores actions | `Model`, `Score` |
| `ranker` | Merges rule & ML scores, applies business policies | `RankedAction` |
| `store` | Optional persistence of recommendations for audit | `RecommendationLog` |

### 3. Extensibility Points

- **Add new rules** – Drop a `.ts` file exporting a `Rule` implementation into `src/rules`.  
- **Swap ML model** – Replace `model.onnx` and update `mlEngine.loadModel()` path.  
- **Custom enrichment** – Implement `IEnricher` interface and register in `bootstrap.ts`.  

---

## Quickstart

### Prerequisites

- Node.js ≥ 18  
- Yarn or npm  
- (Optional) Docker for containerised run  

### 1. Clone & Install

```bash
git clone https://github.com/yourorg/anomaly-insight-recommendation-engine.git
cd anomaly-insight-recommendation-engine
yarn install   # or npm ci
```

### 2. Run locally

```bash
# Build TypeScript sources
yarn build

# Start the server (default port 3000)
yarn start
```

The service will be reachable at `http://localhost:3000`.

### 3. Example request

```bash
curl -X POST http://localhost:3000/recommend \
  -H "Content-Type: application/json" \
  -d '{
        "id": "anom-12345",
        "timestamp": "2026-12-24T14:32:00Z",
        "type": "cpu_spike",
        "metric": {
          "name": "cpu_usage",
          "value": 96.4,
          "unit": "%"
        },
        "tags": {
          "host": "web-01",
          "environment": "production"
        }
      }'
```

#### Sample response

```json
{
  "anomalyId": "anom-12345",
  "recommendations": [
    {
      "action": "restart_instance",
      "description": "Restart the affected host to clear transient load.",
      "confidence": 0.92,
      "estimatedImpact": "high"
    },
    {
      "action": "scale_out",
      "description": "Add an additional instance to the autoscaling group.",