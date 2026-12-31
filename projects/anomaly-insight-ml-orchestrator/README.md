# Anomaly Insight ML Orchestrator
**Category:** Data Science  
**Stack:** Node.js / TypeScript  

Coordinates machine‑learning services, adds Bayesian inference, and provides robust pipeline orchestration for anomaly‑detection workloads.

---

## Overview
The **Anomaly Insight ML Orchestrator** is a lightweight, extensible framework that:

- **Orchestrates** multiple ML micro‑services (e.g., feature extraction, model inference, post‑processing) via a declarative pipeline.
- **Injects Bayesian inference** to refine anomaly scores with prior knowledge and uncertainty quantification.
- **Manages** asynchronous execution, retries, and result aggregation.
- **Exposes** a clean TypeScript API for building, executing, and monitoring pipelines in production or research environments.

Designed for teams that need reproducible, scalable anomaly‑detection workflows without coupling to a specific ML library.

---

## Theory & Architecture
### Core Concepts
| Concept | Description |
|---------|-------------|
| **Pipeline** | Directed acyclic graph (DAG) of `Task`s. Each node can be a synchronous function, an async service call, or a Bayesian updater. |
| **Task** | Small, pure unit of work with a defined input & output schema. Implemented as a `Task<TIn, TOut>` interface. |
| **Bayesian Inference Layer** | Wraps any numeric anomaly score `s` with a conjugate prior (e.g., Beta for probabilities, Gaussian for continuous scores) to produce a posterior distribution `P(s | data)`. |
| **Orchestrator** | Runtime engine that walks the DAG, resolves dependencies, executes tasks concurrently where possible, and handles failures. |
| **Context** | Immutable execution context passed through the pipeline (e.g., request ID, timestamps, global config). |

### Architecture Diagram (textual)

```
┌─────────────────────┐
│  Orchestrator Engine│
└───────▲───────▲─────┘
        │       │
   ┌────┴─────┐ └───────┐
   │ Pipeline │         │
   └────▲─────┘         │
        │               │
   ┌────┴─────┐   ┌─────┴─────┐
   │ Task A   │   │ Task B    │   … (any number)
   └────▲─────┘   └────▲──────┘
        │               │
   ┌────┴─────┐   ┌─────┴─────┐
   │ Service  │   │ Bayesian  │
   │ (REST)   │   │ Updater   │
   └──────────┘   └───────────┘
```

### Data Flow
1. **Input payload** → Orchestrator creates a root `Context`.
2. **Task resolution** – the DAG is topologically sorted; independent tasks are dispatched in parallel.
3. **Service invocation** – each `Task` may call an external ML service (HTTP, gRPC, etc.).
4. **Bayesian update** – raw anomaly scores are wrapped with a prior, producing a posterior distribution.
5. **Aggregation** – final results are merged and returned to the caller.

### Extensibility
- **Custom Priors** – implement `Prior<T>` interface (Beta, Gaussian, Dirichlet, etc.).
- **New Service Adapters** – extend `BaseServiceTask` and plug into the pipeline definition.
- **Plugins** – middleware for logging, tracing (OpenTelemetry), or metrics (Prometheus).

---

## Quickstart
### Prerequisites
```bash
# Node.js >= 18
# Yarn or npm
npm i -g yarn   # optional
```

### Installation
```bash
git clone https://github.com/your-org/anomaly-insight-ml-orchestrator.git
cd anomaly-insight-ml-orchestrator
yarn install   # or npm ci
```

### Minimal Example
Create a file `example.ts`:

```typescript
import {
  Orchestrator,
  Task,
  BayesianUpdater,
  GaussianPrior,
  HttpServiceTask,
} from 'anomaly-insight-ml-orchestrator';

// 1️⃣ Define a service task that calls a remote model
const modelInference = new HttpServiceTask<number, number>({
  name: 'ModelInference',
  url: 'http://localhost:5000/predict',
  method: 'POST',
  // optional: transform request/response
  requestMapper: (input) => ({ features: input }),
  responseMapper: (resp) => resp.score,
});

// 2️⃣ Wrap the raw score with a Bayesian updater
const bayesianScore = new BayesianUpdater<number>({
  name: 'BayesianScore',
  prior: new GaussianPrior({ mean: 0, variance: 1 }), // weak prior
  likelihood: (obs) => ({
    // Gaussian likelihood with fixed variance
    mean: obs,
    variance: 0.5,
  }),
});

// 3️⃣ Build the pipeline DAG
const pipeline = Orchestrator.definePipeline()
  .addTask(modelInference)               // first node
  .addTask(bayesianScore, [modelInference