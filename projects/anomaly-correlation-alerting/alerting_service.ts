import http from "http";
import { Server as WebSocketServer, WebSocket } from "ws";
import jwt, { JwtPayload } from "jsonwebtoken";
import LRUCache from "lru-cache";
import { EventEmitter } from "events";

/**
 * Interface representing an anomaly alert.
 */
export interface Alert {
  /** Unique identifier for the alert */
  id: string;
  /** Unix epoch milliseconds when the alert was generated */
  timestamp: number;
  /** Severity level (e.g., "low", "medium", "high") */
  severity: "low" | "medium" | "high";
  /** Human‑readable message describing the alert */
  message: string;
}

/**
 * Configuration options for the AlertingService.
 */
export interface AlertingServiceOptions {
  /** HTTP server port */
  port: number;
  /** Secret or public key used to verify JWTs */
  jwtSecret: string | Buffer;
  /** Maximum number of alerts stored in the LRU cache */
  cacheSize?: number;
  /** Rate limit: maximum alerts per user per interval (seconds) */
  rateLimitCount?: number;
  /** Rate limit interval in seconds */
  rateLimitInterval?: number;
}

/**
 * Simple token‑bucket rate limiter per user.
 *
 * Tokens are refilled at a constant rate:
 *   refillRate = capacity / interval
 *
 * Allowing an event consumes one token.
 */
class RateLimiter {
  private capacity: number;
  private intervalMs: number;
  private refillRate: number; // tokens per ms
  private users: Map<string, { tokens: number; lastRefill: number }> = new Map();

  constructor(capacity: number, intervalSec: number) {
    this.capacity = capacity;
    this.intervalMs = intervalSec * 1000;
    this.refillRate = capacity / this.intervalMs;
  }

  /**
   * Determines whether the user may receive another alert.
   * @param userId Unique identifier of the user.
   * @returns true if allowed, false otherwise.
   */
  public allow(userId: string): boolean {
    const now = Date.now();
    const state = this.users.get(userId) ?? { tokens: this.capacity, lastRefill: now };
    // Refill tokens based on elapsed time
    const elapsed = now - state.lastRefill;
    const refill = elapsed * this.refillRate;
    state.tokens = Math.min(this.capacity, state.tokens + refill);
    state.lastRefill = now;

    if (state.tokens >= 1) {
      state.tokens -= 1;
      this.users.set(userId, state);
      return true;
    }
    this.users.set(userId, state);
    return false;
  }
}

/**
 * Core service exposing a JWT‑protected WebSocket endpoint for streaming alerts.
 */
export class AlertingService {
  private httpServer: http.Server;
  private wsServer: WebSocketServer;
  private options: Required<AlertingServiceOptions>;
  private alertCache: LRUCache<string, Alert>;
  private rateLimiter: RateLimiter;
  private connections: Map<string, Set<WebSocket>> = new Map(); // userId -> sockets
  private alertEmitter: EventEmitter = new EventEmitter();

  /**
   * Constructs the service.
   * @param opts Configuration options.
   */
  constructor(opts: AlertingServiceOptions) {
    // Apply defaults
    this.options = {
      cacheSize: 1000,
      rateLimitCount: 10,
      rateLimitInterval: 1,
      ...opts,
    };

    // Validate required options
    if (!this.options.port || typeof this.options.port !== "number") {
      throw new Error("Invalid or missing 'port' option.");
    }
    if (!this.options.jwtSecret) {
      throw new Error("Missing 'jwtSecret' option.");
    }

    this.httpServer = http.createServer();
    this.wsServer = new WebSocketServer({ noServer: true });

    this.alertCache = new LRUCache<string, Alert>({
      max: this.options.cacheSize,
    });

    this.rateLimiter = new RateLimiter(
      this.options.rateLimitCount,
      this.options.rateLimitInterval
    );

    this.setupHttpUpgrade();
    this.setupAlertBroadcast();
  }

  /**
   * Starts listening on the configured port.
   */
  public start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.httpServer.listen(this.options.port, (err?: Error) => {
        if (err) {
          reject(err);
        } else {
          console.info(`AlertingService listening on port ${this.options.port}`);
          resolve();
        }
      });
    });
  }

  /**
   * Gracefully shuts down the service.
   */
  public async stop(): Promise<void> {
    for (const sockets of this.connections.values()) {
      for (const ws of sockets) {
        ws.terminate();
      }
    }
    this.connections.clear();
    await new Promise<void>((resolve) => this.wsServer.close(() => resolve()));
    await new Promise<void>((resolve) => this.httpServer.close(() => resolve()));
  }

  /**
   * Pushes a new alert into the system.
   * @param alert Alert object to broadcast.
   * @throws Error if alert validation fails.
   */
  public pushAlert(alert: Alert): void {
    this.validateAlert(alert);
    this.alertCache.set(alert.id, alert);
    this.alertEmitter.emit("alert", alert);
  }

  /**
   * Retrieves recent alerts from the LRU cache.
   * @param limit Maximum number of alerts to return.
   * @returns Array of alerts ordered from newest to oldest.
   */
  public getRecentAlerts(limit: number = 50): Alert[] {
    const alerts: Alert[] = [];
    for (const value of this.alertCache.values()) {
      alerts.push(value);
      if (alerts.length >= limit) break;
    }
    return alerts;
  }

  /** --------------------------------------------------------------------- *
   *  Private helper methods
   *  --------------------------------------------------------------------- */

  private setupHttpUpgrade(): void {
    this.httpServer.on("upgrade", (request, socket, head) => {
      const url = new URL(request.url ?? "", `http://${request.headers.host}`);
      if (url.pathname !== "/alerts") {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }

      const token = url.searchParams.get("token");
      if (!token) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      let payload: JwtPayload;
      try {
        payload = jwt.verify(token, this.options.jwtSecret) as JwtPayload;
      } catch (err) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }

      const userId = typeof payload.sub === "