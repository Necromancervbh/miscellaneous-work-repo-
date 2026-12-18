# Anomaly Insight Scheduler

**Category:** Full‑Stack  
**Stack:** TypeScript • Node.js • Redis  

Schedules, caches, and rate‑limits insight pipelines for batch and real‑time runs.

---

## Overview

The **Anomaly Insight Scheduler** is a lightweight, high‑performance service that orchestrates data‑science insight pipelines. It:

* **Schedules** recurring batch jobs and ad‑hoc real‑time runs.  
* **Caches** pipeline results in Redis to avoid redundant computation.  
* **Rate‑limits** concurrent executions per pipeline, tenant, or resource to protect downstream services.

Designed for micro‑service environments, it can be dropped into any Node.js/TypeScript codebase with a Redis instance.

---

## Theory / Architecture

```
+-------------------+          +-------------------+          +-------------------+
|  Client / API    |  HTTP/WS |  Scheduler Core   | Redis    |  Redis Cluster    |
| (CLI, UI, Service) | <----> | (TS/Node)         | <------> | (Cache + Locks)   |
+-------------------+          +-------------------+          +-------------------+
          |                               |
          |   1. Submit Job Request        |
          |------------------------------>|
          |                               |
          |   2. Acquire Rate‑limit Token |
          |<------------------------------|
          |                               |
          |   3. Check Cache (ResultKey)  |
          |<------------------------------|
          |                               |
          |   4. Enqueue / Execute Job     |
          |------------------------------>|
          |                               |
          |   5. Store Result in Cache     |
          |<------------------------------|
          |                               |
          |   6. Release Token & Notify   |
          |------------------------------>|
```

### Core Components

| Component | Responsibility | Key Types |
|-----------|----------------|-----------|
| **JobQueue** | In‑memory priority queue (FIFO, delayed) | `Job<T>` |
| **RateLimiter** | Distributed token bucket using Redis `SETNX` + TTL | `LimiterConfig` |
| **CacheLayer** | Read‑through/write‑through cache for pipeline outputs | `ResultKey`, `CacheEntry` |
| **Scheduler** | Orchestrates queue, rate‑limiter, and cache; emits events | `SchedulerOptions` |
| **Worker** | Executes the user‑provided pipeline function; handles retries | `PipelineFn<T,R>` |

### Data Flow

1. **Submission** – Client calls `scheduler.schedule(job)`.  
2. **Rate‑limit Check** – Scheduler asks `RateLimiter` for a token; if none, the job is delayed.  
3. **Cache Lookup** – `CacheLayer.get(job.key)` returns a cached result if fresh.  
4. **Execution** – If not cached, the job is placed on `JobQueue`. Workers pull jobs, run the pipeline, and store the result via `CacheLayer.set`.  
5. **Completion** – Scheduler releases the token, emits `job:completed`, and optionally notifies the caller (callback, promise, or event).

All state that must survive process restarts (tokens, cached results, delayed jobs) lives in Redis, making the service horizontally scalable.

---

## Quickstart

### Prerequisites

* Node.js ≥ 18  
* Redis ≥ 6.0 (single node or cluster)  
* Yarn or npm  

### Installation

```bash
# Clone the repo
git clone https://github.com/yourorg/anomaly-insight-scheduler.git
cd anomaly-insight-scheduler

# Install dependencies
yarn install   # or npm ci
```

### Running a Local Instance

```bash
# Start Redis (Docker)
docker run -d --name redis -p 6379:6379 redis:7

# Launch the scheduler
yarn dev   # or npm run dev
```

### Scheduling a Pipeline (TypeScript)

```ts
import { Scheduler, Job, RateLimiterConfig } from 'anomaly-insight-scheduler';
import Redis from 'ioredis';

// 1️⃣  Create a Redis client (shared by all components)
const redis = new Redis({ host: '127.0.0.1', port: 6379 });

// 2️⃣  Configure rate limiting (e.g., max 5 concurrent runs per pipeline)
const limiterConfig: RateLimiterConfig = {
  maxTokens: 5,
  refillIntervalMs: 60_000, // 1 minute
  tokenTTLms: 30_000,        // token expires if job hangs
};

// 3️⃣  Initialise the scheduler
const scheduler = new Scheduler({
  redis,
  limiterConfig,
  defaultTTL: 5 * 60, // cache TTL = 5 min
});

// 4️⃣  Define a pipeline function
async function detectAnomalies(data: number[]): Promise<number[]> {
  // Simulated heavy computation
  await new Promise(r => setTimeout(r,