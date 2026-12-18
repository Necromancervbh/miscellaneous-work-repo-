# Anomaly Insight Aggregator
**Category:** Data Science  
**Stack:** TypeScript • Python  

Aggregates, clusters, and prioritizes anomalies across services, turning noisy alerts into actionable insights.

---  

## Overview
Modern micro‑service ecosystems generate massive streams of telemetry (logs, metrics, traces). Detecting an anomaly is only the first step—operators need to know **which anomalies are related**, **how they evolve**, and **which ones deserve immediate attention**.  

The **Anomaly Insight Aggregator** (AIA) ingests raw anomaly events from any source, groups them into coherent clusters, scores their impact, and surfaces a prioritized list for downstream alerting or dashboarding.

Key capabilities:

| Feature | Description |
|---------|-------------|
| **Multi‑source ingestion** | Supports Kafka, HTTP webhook, or direct SDK calls (TS/Python). |
| **Feature‑rich clustering** | Density‑based (DBSCAN), hierarchical, and custom similarity functions. |
| **Dynamic prioritization** | Combines severity, recurrence, service criticality, and business impact. |
| **Extensible pipelines** | Plug‑in architecture for custom enrichment, post‑processing, or storage back‑ends. |
| **Observability** | Built‑in metrics (Prometheus) and tracing (OpenTelemetry). |

---  

## Theory / Architecture
```
+-------------------+      +-------------------+      +-------------------+
|   Anomaly Source  | ---> |   Ingestion Layer | ---> |   Enrichment Hub  |
+-------------------+      +-------------------+      +-------------------+
                                 |                         |
                                 v                         v
                         +-------------------+   +-------------------+
                         |   Feature Store   |   |   Service Registry|
                         +-------------------+   +-------------------+
                                 |                         |
                                 +-----------+-------------+
                                             |
                                             v
                                   +-------------------+
                                   |   Clustering Core |
                                   +-------------------+
                                             |
                                             v
                                   +-------------------+
                                   |  Prioritization   |
                                   +-------------------+
                                             |
                                             v
                                   +-------------------+
                                   |  Output Adapter   |
                                   +-------------------+
```

### Core Components
| Component | Language | Responsibility |
|-----------|----------|----------------|
| **Ingestion SDK** | TypeScript / Python | Provides thin wrappers for streaming (Kafka, HTTP) and batch uploads. |
| **Feature Store** | Python (pandas/NumPy) | Normalizes anomaly attributes, computes vector embeddings (e.g., time‑windowed histograms, textual embeddings). |
| **Clustering Core** | Python (scikit‑learn, hdbscan) | Executes selected algorithm, returns cluster IDs and centroids. |
| **Prioritization Engine** | TypeScript (Node.js) | Applies a weighted scoring model; supports rule‑based overrides. |
| **Output Adapter** | TypeScript / Python | Publishes results to Alertmanager, Grafana, or a custom webhook. |

### Data Flow
1. **Ingestion** – Raw anomaly JSON is validated and enriched with service metadata.  
2. **Feature Extraction** – Numeric, categorical, and textual fields are transformed into a fixed‑dimensional vector.  
3. **Clustering** – Vectors are clustered; outliers are flagged for separate handling.  
4. **Scoring** – Each cluster receives a priority score:  
   `Score = Σ (w_i * metric_i)` where metrics include severity, frequency, downstream impact, and SLA breach probability.  
5. **Emission** – Prioritized clusters are emitted to downstream systems, optionally persisted for historical analysis.

---  

## Quickstart
### Prerequisites
- Node.js ≥ 18
- Python ≥ 3.9
- Docker (optional, for local Kafka/Prometheus)

### Installation
```bash
# Clone the repo
git clone https://github.com/yourorg/anomaly-insight-aggregator.git
cd anomaly-insight-aggregator

# Install TypeScript SDK
cd ts-sdk
npm install

# Install Python core
cd ../python-core
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### Running a Minimal Pipeline (Python)
```python
# python-core/example/run.py
from aia.ingest import InMemorySource
from aia.pipeline import Pipeline
from aia.clustering import DBSCANClusterer
from aia.prioritizer import SimplePrioritizer

# 1️⃣ Simulated anomaly stream
source = InMemorySource([
    {"service":"auth","metric":"latency","value":1200,"severity":"high","timestamp":1680307200},
    {"service":"auth","metric":"error_rate","value":0.07,"severity":"medium","timestamp":1680307210},
    {"service":"payments","metric":"latency","value":300,"severity":"low","timestamp":1680307220},
])

# 2️⃣ Build pipeline
pipeline = Pipeline(
    source=source,
    clusterer=DBSCANClusterer(eps=0