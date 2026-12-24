# Anomaly Insight Alerting Service
**Category:** Data Science  
**Stack:** TypeScript / Node.js  

Real‑time alerts from anomaly scores with configurable rules.

---

## Overview
The **Anomaly Insight Alerting Service** ingests streaming anomaly scores, evaluates them against a flexible rule engine, and emits alerts instantly. It is designed for:

- **Low‑latency detection** – sub‑second processing from score ingestion to alert dispatch.  
- **Extensible rule definitions** – combine thresholds, temporal windows, and custom predicates.  
- **Scalable deployment** – runs as a stateless Node.js microservice, horizontally scalable behind a load balancer.  
- **Observability** – built‑in metrics (Prometheus), structured logs, and optional webhook integrations.

Typical use‑cases include monitoring IoT sensor drift, fraud detection pipelines, and performance degradation in web services.

---

## Theory / Architecture

```
+-------------------+       +-------------------+       +-------------------+
|   Score Producer  | --->  |   Ingestion API   | --->  |   Rule Engine     |
+-------------------+       +-------------------+       +-------------------+
                                   |                         |
                                   v                         v
                         +-------------------+       +-------------------+
                         |  Message Queue    | --->  |  Alert Dispatcher |
                         +-------------------+       +-------------------+
```

### Core Components
| Component | Responsibility | Key Tech |
|-----------|----------------|----------|
| **Ingestion API** | HTTP/WebSocket endpoint that validates and forwards incoming anomaly scores. | Express, `express-validator` |
| **Message Queue** | Decouples ingestion from processing, provides back‑pressure handling. | RabbitMQ / NATS |
| **Rule Engine** | Evaluates each score against a set of user‑defined rules. Supports: <br>• Simple threshold (`score > 0.9`) <br>• Sliding‑window aggregates (`avg(score, 5m) > 0.8`) <br>• Composite boolean logic (`(A && B) || C`). | `json-rules-engine`, custom TypeScript plugins |
| **Alert Dispatcher** | Sends alerts via configured channels (Slack, email, webhook, etc.) and records them in a persistence store. | `node-fetch`, `nodemailer`, `@slack/web-api` |
| **Metrics & Logging** | Exposes Prometheus metrics and writes structured JSON logs. | `prom-client`, `pino` |

### Data Flow
1. **Score Ingestion** – Producers POST JSON `{ id, timestamp, score }` to `/api/scores`.  
2. **Validation** – Schema validation ensures required fields and numeric ranges.  
3. **Queueing** – Validated messages are published to the `scores` topic.  
4. **Rule Evaluation** – Workers pull messages, compute rule conditions (including any required stateful windows).  
5. **Alert Generation** – When a rule fires, an `Alert` object is created and handed to the dispatcher.  
6. **Delivery & Persistence** – Alerts are sent to configured endpoints and stored in MongoDB for audit.

### Extensibility Points
- **Custom Operators** – Implement `Operator` interface to add domain‑specific calculations.  
- **Dynamic Rule Reload** – Rules are stored in MongoDB; the engine watches for changes and reloads without restart.  
- **Pluggable Transport** – Swap RabbitMQ for Kafka or AWS SQS by providing a compatible `QueueAdapter`.

---

## Quickstart

### Prerequisites
- Node.js ≥ 18  
- Yarn or npm  
- Docker (optional, for local RabbitMQ & MongoDB)

### 1. Clone & Install

```bash
git clone https://github.com/your-org/anomaly-insight-alerting.git
cd anomaly-insight-alerting
yarn install   # or npm ci
```

### 2. Run supporting services (Docker)

```bash
docker compose up -d rabbitmq mongo
```

### 3. Start the service

```bash
# Development mode with hot‑reload
yarn dev
# Production build
yarn build && node dist/index.js
```

The API will be available at `http://localhost:3000`.

### 4. Define a rule (JSON)

Create `rules/example.json`:

```json
{
  "id": "high-anomaly",
  "description": "Alert when anomaly score exceeds 0.9 for 3 consecutive events",
  "conditions": {
    "all": [
      {
        "fact": "consecutiveHigh",
        "operator": "greaterThanInclusive",
        "value": 3
      }
    ]
  },
  "actions": [
    {
      "type": "webhook",
      "url": "https://hooks.example.com/alert"
    }
  ]
}
```

Load the rule into MongoDB (or use the admin UI if provided):

```bash
mongoimport --db anomaly --collection rules --file rules/example.json --jsonArray
```

### 5. Send a score (curl)

```bash
curl -X POST http://localhost:3000/api/scores \
  -H "Content-Type: application/json" \
  -