# Anomaly Insight Recommendation Engine
**Category:** Data Science  
**Stack:** TypeScript / Node.js  
**Description:** Suggests corrective actions for detected anomalies using Bayesian inference.

---

## Overview
The **Anomaly Insight Recommendation Engine** is a lightweight, server‑side library that turns raw anomaly detections into actionable recommendations. By modeling the relationship between observed anomalies and potential root causes with Bayesian inference, the engine can:

- Quantify the probability that a given corrective action will resolve an anomaly.  
- Rank multiple remediation options based on expected effectiveness.  
- Continuously learn from feedback (e.g., “action succeeded/failed”) to improve future suggestions.

The project is written in **TypeScript**, runs on **Node.js**, and can be integrated into monitoring pipelines, alerting systems, or any data‑driven workflow that needs intelligent, data‑backed remediation advice.

---

## Theory / Architecture
### 1. Bayesian Inference Core
At the heart of the engine lies a Bayesian network that captures:

| Node | Meaning |
|------|---------|
| **A** (Anomaly) | Detected deviation (e.g., metric spike, pattern break). |
| **Cᵢ** (Cause) | Latent root‑cause hypotheses (e.g., configuration drift, hardware failure). |
| **Rⱼ** (Remediation) | Candidate corrective actions (e.g., restart service, roll back deployment). |

The joint probability is modeled as:

\[
P(R_j \mid A) \propto P(A \mid C_i) \, P(R_j \mid C_i) \, P(C_i)
\]

- **Prior** `P(C_i)`: learned from historical incident logs.  
- **Likelihood** `P(A | C_i)`: probability of observing the anomaly given a cause (derived from statistical signatures).  
- **Posterior** `P(R_j | A)`: ranking score for each remediation.

### 2. Data Flow
```
[Anomaly Detector] --> (Anomaly Event) --> [Inference Engine] --> (Ranked Recommendations) --> [Consumer]
```

1. **Input** – A JSON payload describing the anomaly (metric name, timestamp, severity, feature vector).  
2. **Feature Extraction** – Converts raw payload into a fixed‑length feature vector used by the likelihood model.  
3. **Inference** – Performs Bayesian updates using priors stored in a lightweight SQLite/JSON store.  
4. **Output** – Returns an ordered list of remediation actions with confidence scores.

### 3. Extensibility
- **Custom Priors** – Plug in domain‑specific priors via `registerPrior(causeId, probability)`.  
- **New Causes/Remediations** – Extend the `CauseCatalog` and `RemediationCatalog` JSON files; the engine automatically incorporates them.  
- **Feedback Loop** – Call `recordOutcome(actionId, success)` to update posteriors in real time.

---

## Quickstart
### Prerequisites
```bash
# Node.js (>=18) and npm/yarn
node -v
npm -v
```

### Installation
```bash
npm install anomaly-insight-engine
```

### Basic Usage
```typescript
import { AnomalyEngine, AnomalyPayload } from 'anomaly-insight-engine';

// 1️⃣ Initialise the engine (optionally provide a custom prior file)
const engine = new AnomalyEngine({
  priorPath: './data/priors.json',   // optional
  dbPath:    './data/engine.db'      // optional SQLite store
});

// 2️⃣ Create an anomaly payload (normally produced by your monitoring system)
const payload: AnomalyPayload = {
  id:          'anomaly-1234',
  metric:      'cpu_utilization',
  timestamp:   Date.now(),
  severity:    'high',
  features: {
    value:      92.5,
    mean:       45.2,
    stdDev:     5.1,
    trend:      'upward',
    windowSize: 5
  }
};

// 3️⃣ Get ranked remediation recommendations
engine.recommend(payload).then(recommendations => {
  console.log('Top recommendations:');
  recommendations.forEach((rec, idx) => {
    console.log(`${idx + 1}. ${rec.action} (confidence: ${(rec.confidence * 100).toFixed(1)}%)`);
  });
});

/*
Sample output:
Top recommendations:
1. Restart service "web-api" (confidence: 84.3%)
2. Scale out instance group (confidence: 71.2%)
3. Roll back to version 1.4.2 (confidence: 58.7%)
*/
```

### Recording Feedback
After you apply a recommended action, feed the outcome back to improve future inference:

```typescript
await engine.recordOutcome({
  anomalyId: 'anomaly-1234',
  actionId:  'restart-web-api',
  succeeded: true
});
```

---

## Complexity Analysis
| Aspect | Complexity | Remarks |
|--------|------------|---------|
| **Inference per anomaly** | **O(|C| · |R|)** | Linear in the number of cause hypotheses (`|C|`) and remediation actions (`|R|`). Typical deployments keep both under a few hundred, yielding sub‑millisecond latency. |
|