# Anomaly Correlation Knowledge Graph Service  
*Category: Data Science*  
*Stack: Python / FastAPI*  

---

## Overview  

The **Anomaly Correlation Knowledge Graph Service** is a lightweight, high‑performance API that builds and serves a knowledge graph connecting detected anomalies, their root causes, and human‑readable explanations.  

- **Interactive Queries** – Retrieve related anomalies, trace causal chains, or ask for explanations via simple REST endpoints.  
- **Dynamic Graph Construction** – Ingest streaming anomaly events, enrich them with metadata, and continuously update the graph.  
- **Extensible** – Plug‑in custom similarity metrics, domain ontologies, or downstream visualization tools.  

Typical use‑cases include:  
- Root‑cause analysis for monitoring pipelines.  
- Automated incident reporting dashboards.  
- Decision‑support systems that need “why did this happen?” answers.  

---

## Theory & Architecture  

### 1. Core Concepts  

| Entity | Description |
|--------|-------------|
| **Anomaly** | A timestamped event flagged by a detection model (e.g., outlier, drift, spike). |
| **RootCause** | A hypothesized source (sensor, service, configuration) that explains one or more anomalies. |
| **Explanation** | Human‑readable narrative generated from graph context (templates, LLMs, rule‑based). |

### 2. Graph Model  

- **Nodes** – `Anomaly`, `RootCause`, `Explanation`.  
- **Edges** –  
  - `CAUSES` (RootCause → Anomaly)  
  - `EXPLAINS` (Explanation → Anomaly)  
  - `RELATED_TO` (Anomaly ↔ Anomaly) based on similarity metrics (temporal proximity, feature overlap).  

The graph is stored in an in‑memory **NetworkX** structure for fast traversal, with optional persistence to Neo4j or SQLite for durability.

### 3. Service Flow  

```
+----------------+      +-------------------+      +-------------------+
|   Ingest API   | ---> |  Graph Builder    | ---> |  Query Engine     |
+----------------+      +-------------------+      +-------------------+
        |                       |                         |
   JSON payload            Similarity &               FastAPI
   (anomaly data)          clustering                 routes
```

1. **Ingest** – `/ingest` receives anomaly payloads (timestamp, metrics, tags).  
2. **Builder** – Computes similarity scores, identifies candidate root causes, creates/updates nodes & edges.  
3. **Query Engine** – Exposes endpoints (`/graph`, `/explain`, `/related`) that run graph traversals and return JSON or GraphViz DOT for visualization.

### 4. Key Algorithms  

- **Similarity Scoring** – Cosine similarity on normalized feature vectors + temporal decay.  
- **Root‑Cause Attribution** – Weighted bipartite matching between anomalies and known cause candidates.  
- **Explanation Generation** – Template rendering (`"{cause} likely triggered {anomaly} at {time}"`) with optional LLM augmentation.

---

## Quickstart  

### Prerequisites  

```bash
python >=3.9
pip install fastapi uvicorn networkx pydantic
```

### 1. Clone & Install  

```bash
git clone https://github.com/yourorg/anomaly-kg-service.git
cd anomaly-kg-service
pip install -r requirements.txt
```

### 2. Run the API  

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

The service will be reachable at `http://localhost:8000`.

### 3. Ingest an Anomaly  

```bash
curl -X POST "http://localhost:8000/ingest" \
     -H "Content-Type: application/json" \
     -d '{
           "id": "anom-001",
           "timestamp": "2026-12-08T14:32:00Z",
           "features": {"cpu": 92.5, "mem": 78.1},
           "tags": ["cpu_spike"]
         }'
```

### 4. Query Related Anomalies  

```bash
curl "http://localhost:8000/related?anomaly_id=anom-001&max_hops=2"
```

**Response (pretty‑printed)**  

```json
{
  "anomaly_id": "anom-001",
  "related": [
    {"id": "anom-005", "score": 0.87},
    {"id": "anom-012", "score": 0.73}
  ]
}
```

### 5. Get an Explanation  

```bash
curl "http://localhost:8000/explain?anomaly_id=anom-001"
```

**Response**  

```json
{
  "anomaly_id": "anom-001",
  "explanation": "High CPU usage on node `web‑01` likely triggered the spike at