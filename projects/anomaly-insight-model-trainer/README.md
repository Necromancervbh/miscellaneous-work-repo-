# Anomaly Insight Model Trainer
**Category:** Data Science  
**Stack:** Python • scikit‑learn  

Train and evaluate anomaly detection models that combine Kalman filtering for state estimation with clustering algorithms for pattern discovery. The package streamlines data preprocessing, model fitting, and performance reporting, enabling rapid experimentation on time‑series and multivariate datasets.

---

## Overview
Anomaly Insight Model Trainer (AIM‑Trainer) provides a high‑level API to:

* **Preprocess** raw time‑series data (missing‑value handling, scaling, windowing).  
* **Apply** a Kalman filter to smooth observations and estimate latent states.  
* **Cluster** the filtered states using algorithms such as DBSCAN, K‑Means, or OPTICS to identify abnormal patterns.  
* **Evaluate** detection performance with precision, recall, F1‑score, and ROC‑AUC.  
* **Export** trained models and visual diagnostics for downstream integration.

The library is built on top of **scikit‑learn** and **filterpy**, keeping dependencies lightweight while offering flexibility for custom pipelines.

---

## Theory / Architecture
```
Raw Data ──► Preprocessor ──► KalmanFilter ──► State Matrix
                                          │
                                          ▼
                                   Clustering Engine
                                          │
                                          ▼
                                   Anomaly Scorer
                                          │
                                          ▼
                                   Evaluation Suite
```

### 1. Preprocessor
* **Imputation** – forward/backward fill, linear interpolation, or model‑based imputation.  
* **Scaling** – StandardScaler, MinMaxScaler, or robust scaling.  
* **Windowing** – Sliding windows (`window_size`, `step`) to convert series into feature vectors.

### 2. Kalman Filter
* **State Transition** `xₖ = A·xₖ₋₁ + wₖ`  
* **Observation Model** `zₖ = H·xₖ + vₖ`  
* **Covariances** – configurable process (`Q`) and measurement (`R`) noise matrices.  
* The filter yields a smoothed estimate `x̂ₖ` and error covariance `Pₖ`, which serve as robust features for downstream clustering.

### 3. Clustering Engine
* **Algorithms** – DBSCAN (density‑based), K‑Means (centroid‑based), OPTICS (hierarchical).  
* **Distance Metrics** – Euclidean, Mahalanobis (leveraging `Pₖ`), or custom kernels.  
* **Labeling** – Points assigned to noise clusters are flagged as potential anomalies.

### 4. Anomaly Scorer
* **Score Functions** – distance to nearest cluster centroid, local outlier factor, or probability under a Gaussian mixture model.  
* **Thresholding** – static percentile, ROC‑optimal cutoff, or user‑defined value.

### 5. Evaluation Suite
* **Metrics** – Precision, Recall, F1, ROC‑AUC, PR‑AUC.  
* **Cross‑validation** – TimeSeriesSplit to respect temporal ordering.  
* **Visualization** – State trajectories, cluster assignments, and anomaly heatmaps.

---

## Quickstart
```bash
# Install the package (and optional visualisation deps)
pip install anomaly-insight-trainer[viz]
```

```python
# example.py
import numpy as np
import pandas as pd
from aim_trainer import AnomalyInsightTrainer

# 1️⃣ Load a time‑series dataset
df = pd.read_csv('data/sensor_readings.csv', parse_dates=['timestamp'])
ts = df.set_index('timestamp')['value'].astype(float)

# 2️⃣ Initialise the trainer
trainer = AnomalyInsightTrainer(
    window_size=30,
    step=5,
    kalman_params=dict(A=1.0, H=1.0, Q=0.01, R=0.1),
    clustering_algo='dbscan',
    clustering_params=dict(eps=0.5, min_samples=5)
)

# 3️⃣ Fit the model
trainer.fit(ts)

# 4️⃣ Predict anomalies on new data
new_series = pd.read_csv('data/new_sensor.csv', parse_dates=['timestamp'])
anomaly_scores = trainer.predict(new_series['value'])

# 5️⃣ Evaluate (if ground truth is available)
y_true = new_series['label']          # 0 = normal, 1 = anomaly
metrics = trainer.evaluate(y_true, anomaly_scores)
print(metrics)

# 6️⃣ Visualise results (optional)
trainer.plot_state_trajectory()
trainer.plot_anomaly_heatmap()
```

**Key steps explained**

| Step | Purpose |
|------|---------|
| **Load data** | Any 1‑D series (or multivariate DataFrame) can be used. |
| **Initialize** | Configure windowing, Kalman filter matrices, and clustering algorithm. |
| **Fit** | Runs preprocessing → Kalman smoothing → clustering. |
| **Predict** | Returns a continuous anomaly score per observation. |
| **Evaluate** | Computes classification metrics when labels are known. |
| **Visualise** | Generates Mat