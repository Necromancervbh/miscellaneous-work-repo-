import { Queue, Worker, QueueScheduler, Job, QueueEvents, QueueOptions, WorkerOptions } from 'bullmq';
import IORedis from 'ioredis';
import LRU from 'lru-cache';
import { WebSocketServer, WebSocket } from 'ws';
import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';

/**
 * Token‑bucket rate limiter.
 *
 * tokens = min(capacity, tokens + (now - lastRefill) * refillRate)
 *
 * - capacity: maximum number of tokens the bucket can hold.
 * - refillRate: tokens added per millisecond.
 * - tokens: current token count.
 * - lastRefill: timestamp of the last refill operation.
 */
class TokenBucketRateLimiter {
    private capacity: number;
    private refillRate: number; // tokens per ms
    private tokens: number;
    private lastRefill: number;

    /**
     * @param capacity Maximum tokens the bucket can hold.
     * @param refillIntervalMs Interval in ms after which the bucket is fully refilled.
     */
    constructor(capacity: number, refillIntervalMs: number) {
        if (!Number.isInteger(capacity) || capacity <= 0) {
            throw new Error('capacity must be a positive integer');
        }
        if (!Number.isInteger(refillIntervalMs) || refillIntervalMs <= 0) {
            throw new Error('refillIntervalMs must be a positive integer');
        }
        this.capacity = capacity;
        this.refillRate = capacity / refillIntervalMs;
        this.tokens = capacity;
        this.lastRefill = Date.now();
    }

    /**
     * Attempts to consume `count` tokens.
     * @returns true if enough tokens were available, false otherwise.
     */
    public tryRemoveTokens(count: number = 1): boolean {
        if (!Number.isInteger(count) || count <= 0) {
            throw new Error('count must be a positive integer');
        }
        this.refill();
        if (this.tokens >= count) {
            this.tokens -= count;
            return true;
        }
        return false;
    }

    private refill(): void {
        const now = Date.now();
        const elapsed = now - this.lastRefill;
        if (elapsed <= 0) return;
        const added = elapsed * this.refillRate;
        this.tokens = Math.min(this.capacity, this.tokens + added);
        this.lastRefill = now;
    }
}

/**
 * Payload for an insight job.
 */
export interface InsightJobPayload {
    [key: string]: any;
}

/**
 * Result of an insight job.
 */
export interface InsightJobResult {
    jobId: string;
    payload: InsightJobPayload;
    result: any;
    completedAt: number;
}

/**
 * Core scheduler handling job registration, processing, rate limiting,
 * caching recent results, and broadcasting completions via WebSocket.
 */
export class InsightScheduler {
    private queue: Queue;
    private worker: Worker;
    private queueScheduler: QueueScheduler;
    private queueEvents: QueueEvents;
    private rateLimiter: TokenBucketRateLimiter;
    private cache: LRU<string, InsightJobResult>;
    private wss: WebSocketServer;
    private redisConnection: IORedis.Redis;
    private readonly queueName = 'insight-jobs';
    private readonly wsPort: number;
    private readonly eventEmitter = new EventEmitter();

    /**
     * @param redisOptions Connection options for Redis.
     * @param wsPort Port number for the WebSocket server.
     * @param rateLimitConfig Configuration for token‑bucket rate limiting.
     * @param cacheOptions Options for the LRU cache.
     */
    constructor(
        redisOptions: IORedis.RedisOptions,
        wsPort: number = 8080,
        rateLimitConfig: { capacity: number; refillIntervalMs: number } = { capacity: 10, refillIntervalMs: 1000 },
        cacheOptions: LRU.Options<string, InsightJobResult> = { max: 1000, ttl: 1000 * 60 * 10 } // 10 min
    ) {
        // Validate inputs
        if (!Number.isInteger(wsPort) || wsPort <= 0 || wsPort > 65535) {
            throw new Error('Invalid WebSocket port');
        }
        this.wsPort = wsPort;

        // Initialize Redis
        this.redisConnection = new IORedis(redisOptions);
        this.redisConnection.on('error', (err) => this.eventEmitter.emit('error', err));

        // Initialize BullMQ components
        const queueOpts: QueueOptions = { connection: this.redisConnection };
        this.queue = new Queue(this.queueName, queueOpts);
        this.queueScheduler = new QueueScheduler(this.queueName, queueOpts);
        this.queueEvents = new QueueEvents(this.queueName, queueOpts);
        this.queueEvents.on('failed', ({ jobId, failedReason }) => {
            this.eventEmitter.emit('jobFailed', { jobId, failedReason });
        });

        // Rate limiter
        this.rateLimiter = new TokenBucketRateLimiter(rateLimitConfig.capacity, rateLimitConfig.refillIntervalMs);

        // LRU cache for recent results
        this.cache = new LRU<string, InsightJobResult>(cacheOptions);

        // WebSocket server
        this.wss = new WebSocketServer({ port: this.wsPort });
        this.wss.on('connection', (ws: WebSocket) => {
            ws.on('error', (err) => this.eventEmitter.emit('wsError', err));
        });

        // Worker processing
        const workerOpts: WorkerOptions = { connection: this.redisConnection };
        this.worker = new Worker(this.queueName, async (job) => this.processJob(job), workerOpts);
        this.worker.on('error', (err) => this.eventEmitter.emit('workerError', err));
    }

    /**
     * Registers a new insight job.
     * @param payload Data required for the insight computation.
     * @returns The generated job ID.
     * @throws Error if rate limiting prevents the job from being queued.
     */
    public async registerJob(payload: InsightJobPayload): Promise<string> {
        if (typeof payload !== 'object' || payload === null) {
            throw new Error('payload must be a non‑null object');
        }

        // Rate limiting check
        if (!this.rateLimiter.tryRemoveTokens(1)) {
            throw new Error('Rate limit exceeded. Please try again later.');
        }

        const jobId = uuidv4();
        try {
            await this.queue.add(jobId, payload, { job