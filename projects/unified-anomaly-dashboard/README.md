# Unified Anomaly Dashboard  

**Category:** Data Science  
**Stack:** TypeScript • React • Node.js  

A real‑time dashboard that ingests multiple data streams, detects anomalies, and clusters them for intuitive visual exploration.

---  

## Overview  

The Unified Anomaly Dashboard (UAD) provides a single pane of glass for monitoring, visualizing, and analyzing anomalies across heterogeneous streaming sources (e.g., IoT telemetry, financial tick data, log streams).  

Key features  

| Feature | Description |
|---------|-------------|
| **Live ingestion** | WebSocket‑based ingestion of unlimited streams with back‑pressure handling. |
| **Anomaly detection** | Pluggable detectors (statistical, ML‑based) run on the server in near‑real time. |
| **Dynamic clustering** | Incremental DBSCAN / HDBSCAN implementation groups related anomalies on‑the‑fly. |
| **Rich visualisation** | React + D3 components: heat‑maps, time‑series, scatter plots, and cluster lenses. |
| **Alerting & export** | Configurable thresholds trigger alerts; results can be exported as CSV/JSON. |

UAD is built as a **full‑stack TypeScript** application: a Node.js backend for data processing and a React front‑end for interactive visualisation.

---  

## Theory / Architecture  

### 1. Data Flow  

```
[Sources] → WebSocket ↔ Node Server → Detector → Clusterer → Redis Cache → React UI
```

1. **Ingestion Layer** – A lightweight WebSocket gateway normalises incoming JSON payloads and writes them to a Redis stream.  
2. **Detection Layer** – Stateless detector functions (e.g., Z‑score, Isolation Forest) consume the stream, emit anomaly events with a confidence score.  
3. **Clustering Layer** – An incremental density‑based algorithm (online DBSCAN) receives anomaly events, updates cluster assignments, and persists the cluster graph in Redis.  
4. **Cache Layer** – The latest anomaly & cluster state are stored in a Redis hash for O(1) reads by the UI.  
5. **Presentation Layer** – A React app subscribes via Socket.IO, receives delta updates, and re‑renders visual components.

### 2. Core Algorithms  

| Component | Algorithm | Complexity (per event) |
|-----------|-----------|------------------------|
| **Anomaly Detector** | Z‑score (windowed mean/var) or Isolation Forest (tree ensemble) | `O(1)` for Z‑score, `O(log t)` for Isolation Forest (`t` = trees) |
| **Incremental DBSCAN** | Online density‑based clustering (maintains ε‑neighbourhood via KD‑tree) | `O(log n)` for neighbourhood query, `O(k)` for cluster merge (`k` = neighbours) |
| **Visualization Layout** | Force‑directed layout for cluster lenses (D3‑force) | `O(m log m)` per layout tick (`m` = visible nodes) |

### 3. System Diagram  

```
+-------------------+      +-------------------+      +-------------------+
|   Data Sources    | ---> |   Node.js Server  | ---> |   Redis (Cache)   |
| (IoT, Logs, etc.)|      |  (TS/Express)    |      |   Streams/Hashes  |
+-------------------+      +-------------------+      +-------------------+
                                   |                         |
                                   | Socket.IO               |
                                   v                         v
                          +-------------------+      +-------------------+
                          |   React Front‑end | <--- |   UI Components   |
                          |   (TS/React)      |      |   (D3, Recharts) |
                          +-------------------+      +-------------------+
```

---  

## Quickstart  

### Prerequisites  

- **Node.js** ≥ 18  
- **npm** ≥ 9 (or **yarn**)  
- **Redis** server running locally on default port (6379)

### 1. Clone & Install  

```bash
git clone https://github.com/yourorg/unified-anomaly-dashboard.git
cd unified-anomaly-dashboard

# Install backend & frontend dependencies
npm install          # root package installs both workspaces
```

### 2. Run Redis (Docker)  

```bash
docker run -d --name uad-redis -p 6379:6379 redis:7-alpine
```

### 3. Start Development Servers  

```bash
# In one terminal – start the Node backend
npm run dev:server   # -> http://localhost:4000

# In another terminal – start the React UI
npm run dev:ui       # -> http://localhost:3000
```

The UI will automatically connect to the backend via Socket.IO and display a placeholder stream.

### 4. Simulate a Data Stream  

```ts
// src/scripts/simulator.ts
import {