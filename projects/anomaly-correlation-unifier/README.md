# Anomaly Correlation Unified API
**Category:** Data Science  
**Stack:** Python / FastAPI  

Unified endpoint aggregating scheduling, graph, and root‑cause results.

---

## Overview
The **Anomaly Correlation Unified API** provides a single, high‑performance RESTful interface that combines three core analytics services:

| Service | Purpose |
|---------|---------|
| **Scheduling** | Generates time‑window suggestions for anomaly detection based on historical patterns. |
| **Graph** | Returns correlation graphs linking anomalous metrics across multiple dimensions. |
| **Root‑Cause** | Computes the most probable drivers behind a detected anomaly using probabilistic inference. |

By exposing a single `/anomaly` endpoint, clients can request all three analyses in one HTTP call, reducing latency, simplifying integration, and ensuring consistent data handling across the pipeline.

Key features  

- **Stateless FastAPI server** – easy to containerise and scale.  
- **Typed Pydantic models** – automatic validation and OpenAPI documentation.  
- **Asynchronous orchestration** – parallel execution of sub‑services for sub‑second response times.  
- **Extensible plugin architecture** – add new analysis modules without touching the core router.

---

## Theory / Architecture
```
+-------------------+       +-------------------+       +-------------------+
|   Client (HTTP)   | <---> |   FastAPI Router  | <---> |   Scheduler Svc   |
+-------------------+       +-------------------+       +-------------------+
                                 |   |
                                 |   +-------------------+
                                 |                       |
                                 v                       v
                         +-------------------+   +-------------------+
                         |   Graph Service   |   |   Root‑Cause Svc  |
                         +-------------------+   +-------------------+
```

1. **Request Flow**  
   - The client sends a JSON payload to `POST /anomaly`.  
   - The router validates the payload with **Pydantic** models (`AnomalyRequest`).  
   - Three coroutine tasks are spawned:
     * `schedule_anomaly()` – queries the time‑series store and returns candidate windows.  
     * `build_correlation_graph()` – pulls metric vectors, computes Pearson/Spearman scores, and builds a NetworkX graph.  
     * `infer_root_cause()` – runs a Bayesian network inference to rank potential drivers.  
   - Results are gathered with `asyncio.gather()` and merged into a single `AnomalyResponse`.

2. **Data Model**  
   - **AnomalyRequest** – includes `metric_id`, `start_ts`, `end_ts`, optional `threshold`.  
   - **AnomalyResponse** – contains `schedule`, `graph` (nodes/edges), and `root_cause` (ranked list).  

3. **Extensibility**  
   - Each sub‑service implements the `BaseAnalyzer` abstract class.  
   - New analyzers can be registered via the `ANALYZER_REGISTRY` dict, automatically discovered at startup.

4. **Performance Considerations**  
   - All I/O (DB calls, external services) are performed with async drivers (`asyncpg`, `httpx`).  
   - CPU‑heavy graph calculations are off‑loaded to a thread pool (`run_in_executor`).  
   - Caching of intermediate results (e.g., metric vectors) is handled by **aioredis** with a configurable TTL.

---

## Quickstart
### Prerequisites
- Python 3.10+
- `uvicorn`, `fastapi`, `pydantic`, `asyncpg`, `httpx`, `networkx`, `aioredis`

```bash
# Clone the repo
git clone https://github.com/yourorg/anomaly-correlation-unified-api.git
cd anomaly-correlation-unified-api

# Create a virtual environment
python -m venv .venv
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt
```

### Run the server
```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

The OpenAPI docs are available at: `http://localhost:8000/docs`

### Example client call
```python
import httpx
import asyncio

async def main():
    payload = {
        "metric_id": "cpu_utilization",
        "start_ts": "2024-10-01T00:00:00Z",
        "end_ts":   "2024-10-07T23:59:59Z",
        "threshold": 0.85
    }

    async with httpx.AsyncClient() as client:
        resp = await client.post("http://localhost:8000/anomaly", json=payload)
        resp.raise_for_status()
        result = resp.json()
        print("Schedule:", result["schedule"])
        print("Graph nodes:", len(result["graph"]["nodes"]))
        print("Top root cause:", result["root_cause"][0])

if __name__ == "__main__":
    asyncio.run(main())
```

### Docker (optional)
```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY . /app
RUN pip install --no-cache-dir -r requirements.txt
EXPOSE 8000
CMD ["uvicorn", "app.main:app",