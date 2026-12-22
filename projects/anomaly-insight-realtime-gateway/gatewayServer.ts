import http from 'http';
import url from 'url';
import crypto from 'crypto';
import { Server as WebSocketServer, WebSocket } from 'ws';
import jwt, { JwtPayload } from 'jsonwebtoken';
import EventEmitter from 'events';

/**
 * RateLimiter implements a token bucket algorithm.
 * Tokens are added at a constant rate `refillRate` (tokens per second) up to `capacity`.
 * Each request consumes `cost` tokens; if insufficient tokens, the request is rejected.
 *
 * Formula:
 *   tokens = min(capacity, tokens + (now - lastRefill) * refillRate)
 */
class RateLimiter {
    private capacity: number;
    private refillRate: number; // tokens per second
    private tokens: number;
    private lastRefill: number; // timestamp in ms

    constructor(capacity: number, refillRate: number) {
        this.capacity = capacity;
        this.refillRate = refillRate;
        this.tokens = capacity;
        this.lastRefill = Date.now();
    }

    /**
     * Attempts to consume `cost` tokens.
     * @returns true if enough tokens were available, false otherwise.
     */
    public tryConsume(cost: number = 1): boolean {
        this.refill();
        if (this.tokens >= cost) {
            this.tokens -= cost;
            return true;
        }
        return false;
    }

    private refill(): void {
        const now = Date.now();
        const elapsedSec = (now - this.lastRefill) / 1000;
        this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillRate);
        this.lastRefill = now;
    }
}

/**
 * Message format exchanged over the WebSocket.
 * All messages are JSON strings with at least a `type` field.
 */
interface WsMessage {
    type: string;
    streamId?: string;
    payload?: any;
}

/**
 * Orchestrator simulates an external service emitting anomaly scores.
 * In production this would be replaced by a real message bus or gRPC client.
 */
class Orchestrator extends EventEmitter {
    // Emits: { streamId: string, score: number, timestamp: number }
    public startEmitting(intervalMs: number = 1000): void {
        setInterval(() => {
            const streamId = `stream-${Math.floor(Math.random() * 5) + 1}`;
            const score = parseFloat((Math.random() * 100).toFixed(2));
            const timestamp = Date.now();
            this.emit('score', { streamId, score, timestamp });
        }, intervalMs);
    }
}

/**
 * Manages subscriptions of WebSocket clients to specific stream IDs.
 */
class SubscriptionManager {
    // streamId => Set of WebSocket connections
    private streamSubscribers: Map<string, Set<WebSocket>> = new Map();

    public subscribe(ws: WebSocket, streamId: string): void {
        if (!this.streamSubscribers.has(streamId)) {
            this.streamSubscribers.set(streamId, new Set());
        }
        this.streamSubscribers.get(streamId)!.add(ws);
    }

    public unsubscribe(ws: WebSocket, streamId: string): void {
        const set = this.streamSubscribers.get(streamId);
        if (set) {
            set.delete(ws);
            if (set.size === 0) {
                this.streamSubscribers.delete(streamId);
            }
        }
    }

    public removeClient(ws: WebSocket): void {
        for (const [streamId, set] of this.streamSubscribers.entries()) {
            if (set.delete(ws) && set.size === 0) {
                this.streamSubscribers.delete(streamId);
            }
        }
    }

    public broadcast(streamId: string, data: any): void {
        const subscribers = this.streamSubscribers.get(streamId);
        if (!subscribers) return;
        const message = JSON.stringify({ type: 'data', streamId, payload: data });
        for (const client of subscribers) {
            if (client.readyState === WebSocket.OPEN) {
                client.send(message);
            }
        }
    }
}

/**
 * Starts the gateway WebSocket server.
 * @param port Port number to listen on.
 * @param jwtSecret Secret used to verify JWT tokens.
 */
export function startGatewayServer(port: number, jwtSecret: string): void {
    const httpServer = http.createServer();
    const wss = new WebSocketServer({ noServer: true });

    const orchestrator = new Orchestrator();
    const subscriptionMgr = new SubscriptionManager();

    // In‑memory per‑IP rate limiters
    const ipRateLimiters: Map<string, RateLimiter> = new Map();
    const RATE_LIMIT_CAPACITY = 30; // max 30 messages
    const RATE_LIMIT_REFILL_RATE = 0.5; // 0.5 tokens per second (~30 per minute)

    // Helper to get client IP (supports proxy headers)
    function getClientIp(req: http.IncomingMessage): string {
        const forwarded = req.headers['x-forwarded-for'];
        if (typeof forwarded === 'string') {
            return forwarded.split(',')[0].trim();
        }
        return req.socket.remoteAddress || '';
    }

    // Upgrade HTTP connection to WebSocket after authentication and rate‑limit check
    httpServer.on('upgrade', (request, socket, head) => {
        const ip = getClientIp(request);
        let limiter = ipRateLimiters.get(ip);
        if (!limiter) {
            limiter = new RateLimiter(RATE_LIMIT_CAPACITY, RATE_LIMIT_REFILL_RATE);
            ipRateLimiters.set(ip, limiter);
        }

        // Rate limit the handshake itself (cost 1)
        if (!limiter.tryConsume()) {
            socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
            socket.destroy();
            return;
        }

        const parsedUrl = url.parse(request.url || '', true);
        const token = parsedUrl.query.token as string | undefined;

        if (!token) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
        }

        try {
            const payload = jwt.verify(token, jwtSecret) as JwtPayload;
            // Optionally attach user info to request for later use
            (request as any).user = payload;
        } catch (err) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
        }

        wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request);
        });
    });

    wss.on('connection', (ws: WebSocket, request: http.IncomingMessage) => {
        const ip = getClientIp(request);
        const limiter = ipRateLimiters.get(ip)!; // guaranteed to exist

        ws.on('message', (data: WebSocket.Data) => {
            // Rate limit each incoming message
            if (!limiter.tryConsume()) {
                ws.send(JSON.stringify({ type: 'error', message: 'Rate limit exceeded' }));
                ws.close(1013, 'Rate limit exceeded');
                return;
            }

            let msg: WsMessage;
            try {
                if (typeof data === 'string') {
                    msg = JSON.parse(data);
                } else if (data instanceof Buffer) {
                    msg = JSON.parse(data.toString('utf8'));
                } else {
                    throw new Error('Unsupported data type');
                }
            } catch (e) {