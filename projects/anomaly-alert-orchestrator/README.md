# Anomaly Alert Orchestrator
**Category:** Full‑Stack  
**Stack:** TypeScript / Node.js  

Routes forecasts and anomaly detections to user‑defined alert channels, enforces per‑user rate limits, and protects every endpoint with JWT authentication.

---  

## Overview  

The **Anomaly Alert Orchestrator** is a lightweight, opinionated service that sits between your data‑science pipelines (forecasts, detections) and the notification infrastructure used by end‑users (Slack, email, PagerDuty, etc.).  

Key capabilities:  

| Feature | Description |
| ------- | ----------- |
| **JWT Auth** | All inbound requests must present a signed JWT. Claims are used to resolve the user’s alert configuration and rate‑limit quota. |
| **Rate Limiting** | Token‑bucket algorithm per user & per channel prevents alert storms while guaranteeing a minimum delivery rate. |
| **Pluggable Alert Channels** | Core adapters for Slack, Email, and Webhook are bundled; custom adapters can be added via a simple interface. |
| **Stateless Routing** | Forecasts and detections are routed based on a declarative JSON rule set stored in a lightweight KV store (Redis). |
| **Observability** | OpenTelemetry traces, Prometheus metrics, and structured logs are emitted out‑of‑the‑box. |

The service is deliberately small (≈ 2 kLOC) so it can be deployed as a single Docker container or as a set of serverless functions.

---  

## Theory / Architecture  

```
+-------------------+          +-------------------+          +-------------------+
|   Client (API)    |  HTTPS   |   Auth Middleware |  JWT    |   Rate‑Limiter    |
|  (Forecast/Detect)|--------->|  (verify, decode) |--------->|  (token bucket)  |
+-------------------+          +-------------------+          +-------------------+
                                   |                                 |
                                   v                                 v
                           +-------------------+            +-------------------+
                           |   Routing Engine  |            |   Alert Dispatcher|
                           | (rule evaluation) |            | (channel adapters)|
                           +-------------------+            +-------------------+
                                   |                                 |
                                   v                                 v
                           +-------------------+            +-------------------+
                           |   Persistence KV  |<---------->|   External APIs   |
                           |   (Redis)         |  config   | (Slack, Email…)   |
                           +-------------------+            +-------------------+
```

### Core Modules  

| Module | Responsibility | Main Types / Interfaces |
|--------|----------------|------------------------|
| **auth.ts** | Verify JWT, extract `sub`, `role`, and custom claims (`alertConfigId`). | `JwtPayload`, `AuthContext` |
| **rateLimiter.ts** | Per‑user token‑bucket; configurable burst & refill rates. | `RateLimiter`, `BucketConfig` |
| **router.ts** | Evaluate JSON rule set (`Rule[]`) against incoming payload; produce a list of `AlertTarget`s. | `Rule`, `Condition`, `AlertTarget` |
| **dispatcher.ts** | Dispatch messages to concrete adapters; retries with exponential back‑off. | `AlertAdapter`, `DispatchResult` |
| **adapters/** | Implementations for Slack, SMTP, generic webhook, etc. | `SlackAdapter`, `EmailAdapter`, `WebhookAdapter` |
| **store.ts** | Thin wrapper around Redis for rule storage, rate‑limit counters, and audit logs. | `KVStore` |
| **metrics.ts** | Expose Prometheus counters/histograms; emit OpenTelemetry spans. | `MetricRegistry` |

### Data Flow  

1. **Request → Auth** – JWT is verified; user ID (`sub`) is attached to the request context.  
2. **Auth → RateLimiter** – Token bucket is consulted; if empty, a `429 Too Many Requests` is returned.  
3. **RateLimiter → Router** – Payload (`forecast` or `detection`) is matched against the user’s rule set (`Rule[]`).  
4. **Router → Dispatcher** – For each matched `AlertTarget`, the appropriate adapter is invoked.  
5. **Dispatcher → External API** – Adapter sends the alert; success/failure is logged and metrics are updated.  

All modules are pure functions where possible, making unit‑testing straightforward (`jest` + `ts-jest`).  

---  

## Quickstart  

### Prerequisites  

| Tool | Minimum Version |
|------|-----------------|
| Node.js | 18