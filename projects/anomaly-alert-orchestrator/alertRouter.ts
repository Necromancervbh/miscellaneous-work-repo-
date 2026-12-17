import { EventEmitter } from 'events';
import WebSocket, { Server as WebSocketServer } from 'ws';
import jwt from 'jsonwebtoken';
import { URL } from 'url';

/**
 * Interface representing a generic detection event.
 */
export interface DetectionEvent {
    /** Unique identifier of the event */
    id: string;
    /** User identifier the event belongs to */
    userId: string;
    /** Measured value that may trigger an alert */
    value: number;
    /** Timestamp of the event in ISO format */
    timestamp: string;
    /** Optional additional payload */
    payload?: Record<string, unknown>;
}

/**
 * Configuration for per‑user threshold rules.
 */
export interface ThresholdRule {
    /** Minimum value to trigger an alert */
    min?: number;
    /** Maximum value to trigger an alert */
    max?: number;
}

/**
 * Configuration for per‑user rate limiting.
 * Implements a token‑bucket algorithm:
 *   tokens = min(capacity, tokens + (now - lastRefill) * refillRate)
 *   allow if tokens >= 1 then tokens -= 1
 */
export interface RateLimitConfig {
    /** Maximum number of alerts allowed in a window */
    capacity: number;
    /** Tokens added per millisecond */
    refillRate: number;
}

/**
 * Simple token‑bucket rate limiter.
 */
class RateLimiter {
    private capacity: number;
    private refillRate: number; // tokens per ms
    private tokens: number;
    private lastRefill: number;

    constructor(config: RateLimitConfig) {
        this.capacity = config.capacity;
        this.refillRate = config.refillRate;
        this.tokens = config.capacity;
        this.lastRefill = Date.now();
    }

    /**
     * Attempts to consume a token.
     * @returns true if a token was consumed, false otherwise.
     */
    public tryConsume(): boolean {
        const now = Date.now();
        const elapsed = now - this.lastRefill;
        // Refill tokens based on elapsed time
        this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillRate);
        this.lastRefill = now;

        if (this.tokens >= 1) {
            this.tokens -= 1;
            return true;
        }
        return false;
    }
}

/**
 * Options required to instantiate the AlertRouter.
 */
export interface AlertRouterOptions {
    /** EventEmitter emitting forecast detection events */
    forecastStream: EventEmitter;
    /** EventEmitter emitting real‑time detection events */
    realtimeStream: EventEmitter;
    /** Secret used to verify JWT tokens */
    jwtSecret: string;
    /** Port on which the WebSocket server will listen */
    wsPort: number;
    /** Mapping of userId to threshold rules */
    userThresholds: Map<string, ThresholdRule>;
    /** Default rate‑limit configuration applied per user */
    defaultRateLimit: RateLimitConfig;
}

/**
 * Core service that orchestrates anomaly detection alerts.
 */
export class AlertRouter {
    private forecastStream: EventEmitter;
    private realtimeStream: EventEmitter;
    private jwtSecret: string;
    private wsPort: number;
    private userThresholds: Map<string, ThresholdRule>;
    private defaultRateLimit: RateLimitConfig;
    private wss: WebSocketServer;
    /** Maps userId to a set of active WebSocket connections */
    private userSockets: Map<string, Set<WebSocket>> = new Map();
    /** Maps userId to its RateLimiter instance */
    private userRateLimiters: Map<string, RateLimiter> = new Map();

    constructor(options: AlertRouterOptions) {
        this.forecastStream = options.forecastStream;
        this.realtimeStream = options.realtimeStream;
        this.jwtSecret = options.jwtSecret;
        this.wsPort = options.wsPort;
        this.userThresholds = options.userThresholds;
        this.defaultRateLimit = options.defaultRateLimit;

        this.wss = new WebSocketServer({ port: this.wsPort });
        this.setupWebSocketHandlers();
        this.setupStreamHandlers();
    }

    /**
     * Starts the router. Currently all work is done in the constructor,
     * but this method can be used for future async initialization.
     */
    public async start(): Promise<void> {
        // No-op for now; kept for API compatibility.
        console.info(`AlertRouter WebSocket listening on port ${this.wsPort}`);
    }

    /**
     * Gracefully shuts down the router, closing all connections.
     */
    public async stop(): Promise<void> {
        this.wss.close();
        this.userSockets.forEach(sockets => {
            sockets.forEach(ws => ws.terminate());
        });
        this.userSockets.clear();
        this.userRateLimiters.clear();
    }

    /**
     * Sets up WebSocket connection handling, including JWT authentication.
     */
    private setupWebSocketHandlers(): void {
        this.wss.on('connection', (ws: WebSocket, request) => {
            // Expect JWT token as a query parameter: ?token=...
            let token: string | null = null;
            try {
                const url = new URL(request.url ?? '', `http://${request.headers.host}`);
                token = url.searchParams.get('token');
                if (!token) {
                    throw new Error('Missing token');
                }
            } catch (err) {
                ws.close(1008, 'Invalid authentication request');
                return;
            }

            let payload: any;
            try {
                payload = jwt.verify(token, this.jwtSecret);
            } catch (err) {
                ws.close(1008, 'Invalid JWT');
                return;
            }

            const userId = payload?.sub;
            if (typeof userId !== 'string' || userId.length === 0) {
                ws.close(1008, 'Invalid JWT payload');
                return;
            }

            // Register socket
            if (!this.userSockets.has(userId)) {
                this.userSockets.set(userId, new Set());
            }
            this.userSockets.get(userId)!.add(ws);
            console.info(`WebSocket connected for user ${userId}`);

            // Clean up on close
            ws.on('close', () => {
                const set = this.userSockets.get(userId);
                if (set) {
                    set.delete(ws);
                    if (set.size === 0) {
                        this.userSockets.delete(userId);
                    }
                }
                console.info(`WebSocket disconnected for user ${userId}`);
            });

            // Optional: handle ping/pong or client messages if needed
            ws.on('error', (err) => {
                console.error(`WebSocket error for user ${userId}:`, err);
            });
        });
    }

    /**
     * Subscribes to forecast and real‑time streams.
     */
    private setupStreamHandlers(): void {
        this.forecastStream.on('event', (event: unknown) => {
            this.handleIncoming