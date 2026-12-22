# Anomaly Insight Real‑Time Gateway

**Category:** Full‑Stack  
**Stack:** Node.js • TypeScript • WebSocket  

Stream live anomaly scores via authenticated, rate‑limited WebSocket endpoints. The gateway acts as a thin, high‑performance façade over your anomaly detection engine, delivering scores to browsers, dashboards, or downstream services in real time.

---  

## Overview  

The **Anomaly Insight Real‑Time Gateway** (AIRG) provides:

- **Secure WebSocket streaming** – Clients must present a JWT‑style token before receiving data.  
- **Fine‑grained rate limiting** – Per‑client and per‑IP quotas protect the backend from abuse.  
- **Stateless scaling** – Horizontal scaling is achieved via a shared Redis pub/sub bus.  
- **Zero‑copy JSON serialization** – Leveraging `JSON.stringify` on pre‑validated objects for minimal latency.  

Typical use‑cases:

| Use‑case | Example |
|----------|---------|
| Real‑time monitoring dashboards | Plot anomaly scores on a live chart. |
| Alerting pipelines | Forward scores to alerting services (PagerDuty, Slack). |
| Edge analytics | Push scores to IoT devices for on‑device decisions. |

---  

## Theory / Architecture  

```
+-------------------+        +-------------------+        +-------------------+
|  Client (Browser) | <----> |  AIRG (Node.js)   | <----> |  Anomaly Engine   |
+-------------------+  WS    +-------------------+  Pub/Sub+-------------------+
        ^                     ^          ^                ^
        |                     |          |                |
        |   JWT Auth          |          |   Redis        |
        +---------------------+          +----------------+
```

1. **Authentication** – On the initial WebSocket handshake the client sends an `Authorization: Bearer <token>` header. The gateway validates the token against a configurable JWK set or internal secret. Invalid tokens cause an immediate `401` and connection close.

2. **Rate Limiting** –  
   - **Token bucket** per client ID (default 20 msgs/sec).  
   - **IP‑wide bucket** to mitigate DDoS (default 200 msgs/sec).  
   - Implemented with `ioredis` atomic scripts for distributed consistency.

3. **Message Flow** –  
   - The anomaly engine publishes JSON payloads (`{timestamp, entityId, score}`) to a Redis channel (`anomaly:scores`).  
   - AIRG subscribes, deserializes, and forwards to all authorized WebSocket sessions that have subscribed to the relevant entity (optional filter via query param `?entity=xyz`).  
   - If a client exceeds its bucket, the message is dropped and a `rate_limit` warning is emitted.

4. **Horizontal Scaling** –  
   - Each instance is stateless; all coordination (auth cache, rate limits, pub/sub) lives in Redis.  
   - Load balancers can perform sticky sessions based on the JWT `sub` claim or simply round‑robin.

5. **Health & Observability** –  
   - `/healthz` (liveness) and `/readyz` (readiness) HTTP endpoints.  
   - Prometheus metrics: `ws_connections_total`, `ws_messages_sent`, `rate_limit_violations`.  

---  

## Quickstart  

### Prerequisites  

- Node.js **≥ 18**  
- Redis **≥ 6.2** (running locally or reachable via `REDIS_URL`)  
- A JWT secret or JWK URL for auth  

### Installation  

```bash
# Clone the repo
git clone https://github.com/yourorg/anomaly-insight-gateway.git
cd anomaly-insight-gateway

# Install dependencies
npm ci

# Build TypeScript sources
npm run build
```

### Configuration  

Create a `.env` file (or export variables) with at least:

```dotenv
PORT=8080
REDIS_URL=redis://localhost:6379
JWT_SECRET=super-secret-key   # or JWT_JWK_URL=https://example.com/.well-known/jwks.json
RATE_LIMIT_CLIENT=20          # msgs per second per client
RATE_LIMIT_IP=200             # msgs per second per IP
```

### Run  

```bash
npm start
```

The gateway will listen on `ws://localhost:8080/ws` for WebSocket connections and on `http://localhost:8080/healthz` for health checks.

### Client Example (TypeScript)

```ts
import WebSocket from 'ws';

// Replace with a real token issued by your auth service
const token = 'eyJhb