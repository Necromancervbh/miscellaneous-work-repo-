# Anomaly Correlation Root‑Cause Service
**Category:** Data Science  
**Stack:** Python • FastAPI  

A lightweight, high‑performance service that ingests streams of anomaly alerts, builds Bayesian networks on‑the‑fly, and returns the most probable root causes for correlated anomalies.

---

## Overview
Modern monitoring pipelines generate thousands of anomaly events per hour across heterogeneous systems (metrics, logs, traces). Detecting that two or more anomalies are **correlated** and pinpointing the underlying failure is a non‑trivial inference problem.  

The **Anomaly Correlation Root‑Cause Service** (ACRCS) solves this by:

* **Collecting** anomaly payloads via a RESTful API.
* **Learning** a dynamic Bayesian network (BN) that captures conditional dependencies among observed signals.
* **Performing** exact or approximate inference to rank candidate root causes.
* **Returning** a concise, machine‑readable response that downstream automation can act upon (e.g., ticket creation, auto‑remediation).

The service is container‑ready, stateless, and can be horizontally scaled behind a load balancer.

---

## Theory & Architecture

### 1. Bayesian Network Model
* **Nodes** – Individual observable signals (e.g., CPU usage, latency, error rate) and latent root‑cause variables.
* **Edges** – Directed conditional dependencies learned from historical co‑occurrence patterns using structure learning (e.g., Hill‑Climbing with BIC scoring) or supplied a priori.
* **Parameters** – Conditional Probability Tables (CPTs) estimated via Maximum Likelihood or Bayesian Dirichlet priors.

The BN enables computation of the posterior probability:

\[
P(\text{RootCause}=c \mid \text{Observed Anomalies}=A)
\]

for each candidate cause *c* given the set of observed anomalies *A*.

### 2. Service Components
| Component | Responsibility | Tech |
|-----------|----------------|------|
| **API Layer** | FastAPI endpoints for ingestion, model updates, and inference | FastAPI, Pydantic |
| **Model Engine** | Structure learning, CPT updates, inference (exact via Variable Elimination or approximate via Loopy Belief Propagation) | `pgmpy`, NumPy |
| **Persistence** | Optional SQLite/PostgreSQL store for historic anomalies & learned BN snapshots | SQLAlchemy |
| **Scheduler** | Periodic retraining (e.g., nightly) to incorporate new data | APScheduler |
| **Metrics** | Prometheus‑compatible health & performance metrics | `prometheus_client` |

### 3. Data Flow
1. **POST /anomalies** – Client submits a JSON payload describing a new anomaly (timestamp, signal ID, severity, metadata).  
2. Service validates and stores the event.  
3. If a **batch window** (configurable) is reached, the Model Engine updates the BN structure/parameters.  
4. **GET /rootcause?ids=…** – Client requests root‑cause inference for a set of anomaly IDs.  
5. Engine runs inference, returns ranked causes with posterior probabilities.

### 4. Extensibility
* **Custom Priors** – Plug in domain‑specific prior CPTs via a simple JSON schema.  
* **Alternative Inference** – Swap the inference backend (e.g., `libpgm`, custom Cython implementation).  
* **Streaming Mode** – Replace batch retraining with online structure learning for sub‑second updates.

---

## Quickstart

### Prerequisites
```bash
python >=3.9
pip install -r requirements.txt
```

### Run locally (Docker)
```bash
docker build -t acrcs .
docker run -p 8000:8000 acrcs
```

### Example usage

```python
import requests
import json
from datetime import datetime

BASE_URL = "http://localhost:8000"

# 1️⃣ Submit a few correlated anomalies
anomalies = [
    {
        "timestamp": datetime.utcnow().isoformat(),
        "signal_id": "cpu_usage",
        "severity": "high",
        "metadata": {"host": "web-01"}
    },
    {
        "timestamp": datetime.utcnow().isoformat(),
        "signal_id": "request_latency",
        "severity": "medium",
        "metadata": {"service": "checkout"}
    }
]

for a in anomalies:
    resp = requests.post(f"{BASE_URL}/anomalies", json=a)
    resp.raise_for_status()
    print("Submitted:", resp.json()["anomaly_id"])

# 2️⃣ Ask for root‑cause inference
ids = ",".join([r.json()["anomaly_id"] for r in requests.post(f"{BASE_URL}/anomalies", json=a) for a in anomalies])
response = requests.get(f"{BASE_URL}/rootcause", params={"ids": ids})
response.raise_for_status()
root_causes = response.json()

print("\nRoot‑cause ranking:")
for rc in root_causes["candidates"]:
    print(f"- {rc['cause']} (p={rc['probability']:.3f})")
```

**Expected output (illustrative)**
```
Submitted: a1f3c9e2-...
Submitted: 7b4