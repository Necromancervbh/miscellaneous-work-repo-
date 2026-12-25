# Anomaly Insight Orchestrator
**Category:** Data Science  
**Stack:** TypeScript / Node.js  

Coordinates alerts, analytics, and dashboards via a unified API, enabling data‑science teams to build, monitor, and visualize anomaly‑detection pipelines with minimal friction.

---

## Overview
The **Anomaly Insight Orchestrator** (AIO) is a lightweight, extensible engine that:

* **Ingests** raw event streams or batch datasets.  
* **Triggers** configurable anomaly‑detection models (statistical, ML, rule‑based).  
* **Routes** detection results to alerting channels (email, Slack, PagerDuty).  
* **Feeds** analytics dashboards (Grafana, custom React UI) through a single, versioned REST/GraphQL API.  

AIO abstracts the plumbing so you can focus on model innovation and UI/UX, not on integration glue.

---

## Theory / Architecture
```
+-------------------+       +-------------------+       +-------------------+
|   Data Sources    | --->  |   Ingestion Layer | --->  |   Normalization  |
+-------------------+       +-------------------+       +-------------------+
                                   |
                                   v
                           +-------------------+
                           |   Orchestration   |
                           |   Engine (AIO)    |
                           +-------------------+
                         /      |          \      \
                        v       v           v      v
   +----------------+  +----------------+  +----------------+  +----------------+
   |  Model Runner  |  |  Alert Router  |  |  Analytics API |  |  Dashboard UI |
   +----------------+  +----------------+  +----------------+  +----------------+
```

### Core Components
| Component | Responsibility | Key Technologies |
|-----------|----------------|------------------|
| **Ingestion Layer** | Pulls data from Kafka, HTTP, files; buffers with back‑pressure handling. | `kafkajs`, `fastify`, `bullmq` |
| **Normalization** | Transforms heterogeneous payloads into a canonical `Event` schema. | `class-transformer`, `zod` |
| **Orchestration Engine** | Schedules model execution, maintains state, resolves dependencies. | `node-cron`, `rxjs`, `typeorm` |
| **Model Runner** | Executes user‑provided anomaly detectors (TS/JS functions, Python micro‑services via gRPC). | `worker_threads`, `grpc-node` |
| **Alert Router** | Maps detection outcomes to configured channels, supports retry & deduplication. | `nodemailer`, `@slack/web-api`, `pagerduty` |
| **Analytics API** | Exposes unified REST/GraphQL endpoints for dashboards and external consumers. | `express`, `apollo-server` |
| **Dashboard UI** *(optional)* | Consumes the Analytics API to render time‑series, heatmaps, and incident timelines. | `react`, `recharts`, `tailwindcss` |

### Data Flow
1. **Ingestion** receives raw events → **Normalization** produces `Event` objects.  
2. **Orchestration** evaluates schedule/trigger rules → dispatches to **Model Runner**.  
3. Model returns `AnomalyResult` (score, severity, metadata).  
4. **Alert Router** checks thresholds → sends alerts via configured providers.  
5. Results are persisted and served through the **Analytics API** for dashboards.

---

## Quickstart

### Prerequisites
* Node.js >= 18  
* Yarn or npm  
* (Optional) Docker for running Kafka & Redis in dev mode  

### Installation
```bash
# Clone the repo
git clone https://github.com/yourorg/anomaly-insight-orchestrator.git
cd anomaly-insight-orchestrator

# Install dependencies
yarn install   # or npm ci

# Set up environment (copy the template)
cp .env.example .env
# Edit .env to match your local dev services
```

### Run the development stack
```bash
# Start dependent services (Kafka, Redis) via Docker Compose
docker compose up -d

# Launch the orchestrator in watch mode
yarn dev   # or npm run dev
```

### Minimal Code Example
Create a simple rule‑based detector and register it via the public API.

```typescript
// src/detectors/simpleThreshold.ts
import { Detector, Event, AnomalyResult } from '../types';

export const simpleThreshold: Detector = {
  name: 'simple-threshold',
  description: 'Flags events where value exceeds a static threshold.',
  configSchema: {
    threshold: { type: 'number', default: 100 },
  },

  async run(event: Event, config: { threshold: number }): Promise<AnomalyResult> {
    const isAnomaly = event.payload.value > config.threshold;
    return {
      eventId: event.id,
      detector: 'simple-threshold',
      score: isAnomaly ? 1 : 0,
      severity: isAnomaly ? 'high' : 'none',
      metadata: { observed: event.payload.value, threshold: config