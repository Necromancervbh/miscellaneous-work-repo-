# Realtime Anomaly Insight Service  

**Category:** Data Science  
**Stack:** Node.js • TypeScript • WebSocket  
**Description:** Live streaming anomaly detection powered by a Kalman filter  

---  

## Overview  

The **Realtime Anomaly Insight Service** (RAIS) ingests high‑frequency sensor or metric streams via WebSocket, applies a Kalman filter to estimate the underlying signal, and instantly flags observations that deviate beyond a configurable confidence interval.  

Key benefits  

| Feature | Benefit |
|---------|---------|
| **Low latency** – end‑to‑end detection in < 50 ms per sample |
| **Statistical rigor** – Kalman filter provides optimal linear‑Gaussian estimation |
| **Scalable** – stateless WebSocket workers can be horizontally scaled |
| **Typed safety** – full TypeScript typings for data contracts |
| **Extensible** – plug‑in architecture for custom filters or alert channels |

---  

## Theory / Architecture  

### 1. Kalman Filter Primer  

A Kalman filter models a system as  

\[
\begin{aligned}
x_{k} &= A\,x_{k-1} + B\,u_{k} + w_{k} \\
z_{k} &= H\,x_{k} + v_{k}
\end{aligned}
\]

* **\(x_k\)** – hidden state (e.g., true sensor value)  
* **\(z_k\)** – observed measurement  
* **\(w_k, v_k\)** – zero‑mean Gaussian noise with covariances **Q** and **R**  

The filter iteratively performs  

1. **Predict** – estimate next state & covariance  
2. **Update** – incorporate the new measurement, compute the Kalman gain **K**, and correct the state  

Anomalies are detected when the residual  

\[
r_k = z_k - H\hat{x}_k
\]

exceeds a multiple **\(\alpha\)** of the residual covariance **S** (e.g., \(|r_k| > 3\sqrt{S}\)).  

### 2. System Components  

```
+-------------------+          +-------------------+          +-------------------+
|   WebSocket Client| <--ws--> |   RAIS Server     | <--db--> |   Persistence DB |
| (sensor, UI, etc) |          | (Node.js/TS)      |          | (optional)       |
+-------------------+          +-------------------+          +-------------------+
          |                               |
          | 1. Stream raw measurements    |
          v                               v
   +-------------------+        +-------------------+
   |   Connection Hub  |        |   Kalman Engine   |
   +-------------------+        +-------------------+
          |                               |
          | 2. Predict / Update           |
          v                               v
   +-------------------+        +-------------------+
   |   Anomaly Detector| ----> |   Alert Dispatcher|
   +-------------------+        +-------------------+
```

* **Connection Hub** – manages WebSocket sessions, validates JSON payloads, and distributes messages to the processing pipeline.  
* **Kalman Engine** – maintains a per‑client filter instance (`KalmanFilter<T>`). All matrix ops use the lightweight `ml-matrix` library.  
* **Anomaly Detector** – computes residuals and decides if an observation is an outlier based on the configurable sigma threshold.  
* **Alert Dispatcher** – pushes anomaly events back to the client (WebSocket) and optionally to external sinks (Kafka, HTTP webhook, etc.).  

### 3. Data Flow  

1. **Client → Server**: `{ timestamp: number, value: number }` (JSON)  
2. **Server**:  
   * Retrieve or create filter state for the client ID.  
   * `predict()` → `update(measurement)`.  
   * Compute residual & confidence interval.  
   * If anomalous → emit `{ anomaly: true, ... }`.  
3. **Server → Client**: Same JSON envelope enriched with `prediction`, `confidence`, and `anomaly` flag.  

---  

## Quickstart  

### Prerequisites  

* Node.js **≥ 18**  
* Yarn or npm  
* (Optional) Docker for containerised deployment  

### 1. Clone & Install  

```bash
git clone https://github.com/yourorg/realtime-anomaly-insight.git
cd realtime-anomaly-insight
yarn install   # or npm ci
```

### 2. Run the service  

```bash
# Development mode with hot‑reload
yarn dev

# Production build
yarn build && node dist/index.js
```

The server listens on **`ws://localhost:8080`** by default.  

### 3. Simple client example (TypeScript)  

```ts
import WebSocket from 'ws';

// Connect to the RAIS server
const ws = new WebSocket('ws://localhost:8080');

// Send a measurement every 100 ms
let t = Date.now();
setInterval(() => {
  const payload = {
    timestamp: t,
    value: Math.sin(t / 1000) + (Math.random() - 0.5) *