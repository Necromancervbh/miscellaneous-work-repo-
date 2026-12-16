# Real‑Time Anomaly Detection Service
**Category:** Data Science  
**Stack:** TypeScript / Node.js  

Streaming anomaly detection using a Kalman filter for state estimation combined with unsupervised clustering to surface outliers in real‑time data streams.

---

## Overview
The Real‑Time Anomaly Detection Service ingests high‑velocity time‑series data, continuously estimates the underlying signal with a Kalman filter, and flags observations that deviate significantly from the predicted state. Detected anomalies are further grouped using an online clustering algorithm (e.g., DBSCAN‑Lite) to provide context‑aware alerts and reduce false positives.

Key features:

- **Low‑latency processing** – Designed for sub‑millisecond per‑event handling.  
- **Statistical rigor** – Kalman filter provides optimal linear‑Gaussian state estimation.  
- **Adaptive clustering** – Dynamically groups anomalies to identify patterns or systemic issues.  
- **Extensible API** – Plug‑and‑play with any Node.js data source (Kafka, WebSockets, HTTP, etc.).  

---

## Theory / Architecture

### 1. Kalman Filter Layer
| Component | Role |
|-----------|------|
| **State vector (xₖ)** | Represents the latent true value of the metric at time *k*. |
| **Transition model (F)** | Predicts the next state (`xₖ = F·xₖ₋₁ + wₖ`). |
| **Observation model (H)** | Maps the hidden state to observable measurements (`zₖ = H·xₖ + vₖ`). |
| **Process noise (Q)** | Captures model uncertainty. |
| **Measurement noise (R)** | Captures sensor/measurement uncertainty. |

The filter performs the classic **predict → update** cycle for each incoming sample, yielding a posterior mean µₖ and covariance Σₖ. The **innovation** (residual) `eₖ = zₖ – H·µₖ|ₖ₋₁` and its normalized Mahalanobis distance are used as anomaly scores.

### 2. Anomaly Scoring
- Compute **standardized residual**: `sₖ = eₖᵀ·Sₖ⁻¹·eₖ` where `Sₖ = H·Σₖ|ₖ₋₁·Hᵀ + R`.  
- Flag as anomaly if `sₖ > τ` (τ is a chi‑square threshold, e.g., 95th percentile).

### 3. Online Clustering Layer
- **DBSCAN‑Lite** (or incremental OPTICS) consumes anomaly points `(timestamp, score, optional features)`.  
- Core points are defined by a radius ε and minimum points *minPts*.  
- Clusters evolve as new anomalies arrive; points that no longer belong to any cluster are treated as isolated outliers.

### 4. Service Flow
```
┌─────────────┐   1. ingest   ┌─────────────┐   2. predict   ┌─────────────┐
│ Data Source │ ───────────► │ Kalman Filter│ ───────────► │ Anomaly Scorer│
└─────┬───────┘               └─────┬───────┘               └─────┬───────┘
      │                           │                               │
      │   3. emit anomaly score   │   4. threshold check          │
      ▼                           ▼                               ▼
┌─────────────┐   5. stream   ┌─────────────┐   6. cluster   ┌─────────────┐
│   API / WS │ ◄───────────── │   Service   │ ◄───────────── │  Clusterer │
└─────────────┘               └─────────────┘               └─────────────┘
```

---

## Quickstart

### Prerequisites
```bash
# Node.js (>=18) and npm
node -v
npm -v
```

### Installation
```bash
git clone https://github.com/yourorg/real-time-anomaly-service.git
cd real-time-anomaly-service
npm install
```

### Running the service
```bash
# Start the server (default port 3000)
npm start
```

### Code Example – Consuming the API

```typescript
import { WebSocket } from 'ws';

// Connect to the anomaly stream
const ws = new WebSocket('ws://localhost:3000/stream');

// Listen for anomaly events
ws.on('message', (data: string) => {
  const event = JSON.parse(data);
  console.log('🚨 Anomaly detected:', event);
});

// Simulate a noisy sensor sending data every 100 ms
setInterval(() => {
  const timestamp = Date.now();
  const value = Math.sin(timestamp / 1000) + (Math.random() - 0.5) * 0.2;
  fetch('http://localhost:3000/ingest', {
    method: 'POST