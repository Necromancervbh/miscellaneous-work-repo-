# Anomaly Insight ML Service  

**Category:** Data Science  
**Stack:** TypeScript • Node.js • TensorFlow.js  

A lightweight, container‑ready microservice that performs real‑time anomaly detection on streaming numeric data. It combines a Kalman filter for noise reduction and state estimation with DBSCAN clustering to flag outliers, all running in the browser‑compatible TensorFlow.js runtime.

---  

## Overview  

Anomaly Insight exposes a simple HTTP/JSON API that accepts a time‑ordered series of measurements and returns:

| Field | Description |
|-------|-------------|
| `filtered` | The Kalman‑filtered signal (denoised). |
| `clusters` | DBSCAN cluster assignments for each point. |
| `anomalies` | Indices of points classified as noise (i.e., anomalies). |
| `metadata` | Processing timestamps & model version. |

Key features  

* **Real‑time ready** – Process one sample at a time or small batches with sub‑millisecond latency.  
* **Stateless inference** – No model training required at runtime; the service loads pre‑computed DBSCAN parameters.  
* **Type‑safe API** – Full TypeScript typings for request/response objects.  
* **Deploy anywhere** – Runs on Node.js, Docker, or serverless platforms (AWS Lambda, Cloudflare Workers).  

---  

## Theory & Architecture  

### 1. Kalman Filter (Signal Pre‑processing)  

The Kalman filter models the observed measurement `z_t` as a noisy observation of a hidden state `x_t`:

```
x_t = A * x_{t-1} + B * u_t + w_t      (process model)
z_t = H * x_t + v_t                    (observation model)
```

* **A** – State transition matrix (identity for 1‑D series).  
* **H** – Observation matrix (also identity).  
* **w_t**, **v_t** – Gaussian process & measurement noise (tuned via hyper‑parameters).  

The filter recursively performs **predict** → **update** steps, delivering an optimal linear estimate of the true signal while smoothing out high‑frequency noise.

### 2. DBSCAN (Density‑Based Clustering)  

After filtering, the service feeds the cleaned series into DBSCAN:

* **ε (eps)** – Maximum distance between two points to be considered neighbors.  
* **minPts** – Minimum number of points required to form a dense region.  

DBSCAN classifies points as:  

* **Core** – Belongs to a dense region.  
* **Border** – Reachable from a core point but not dense itself.  
* **Noise** – Not reachable → flagged as an anomaly.  

Because DBSCAN does not assume any underlying distribution, it works well for irregular, multimodal data streams.

### 3. Service Flow  

```
┌─────────────────────┐
│  HTTP Request (JSON)│
└───────┬─────────────┘
        │
        ▼
┌─────────────────────┐   1. Parse payload
│  Request Validator  │───────────────────────┐
└───────┬─────────────┘                       │
        ▼                                   ▼
┌─────────────────────┐   2. Kalman filter (TensorFlow.js)
│  KalmanEngine (TF.js)│───────────────────────►│
└───────┬─────────────┘                       │
        ▼                                   ▼
┌─────────────────────┐   3. DBSCAN clustering (custom TS impl)
│  DBSCANEngine       │───────────────────────►│
└───────┬─────────────┘                       │
        ▼                                   ▼
┌─────────────────────┐   4. Build response payload
│  Response Builder   │───────────────────────►│
└───────┬─────────────┘                       │
        ▼                                   ▼
┌─────────────────────┐   5. HTTP Response (JSON)
│  HTTP Server (Express)│───────────────────────►│
└─────────────────────┘
```

All heavy lifting (matrix ops, vectorized updates) is delegated to **TensorFlow.js**, ensuring GPU acceleration when available.

---  

## Quickstart  

### Prerequisites  

* Node.js ≥ 18  
* npm or yarn  
* (Optional) Docker for containerised deployment  

### 1. Install  

```bash
# Clone the repo
git clone https://github.com/yourorg/anomaly-insight-ml-service.git
cd anomaly-insight-ml-service

# Install dependencies
npm ci
# or