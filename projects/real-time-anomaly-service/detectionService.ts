import * as http from 'http';
import * as url from 'url';
import * as crypto from 'crypto';
import WebSocket, { Server as WebSocketServer } from 'ws';
import jwt from 'jsonwebtoken';
import DBSCAN from 'ml-dbscan';

// ---------- Configuration ----------
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';
const PORT = Number(process.env.PORT) || 8080;
const MAX_MESSAGES_PER_INTERVAL = 20; // rate limit: messages
const RATE_LIMIT_INTERVAL_MS = 1000; // per second
const RESIDUAL_WINDOW_SIZE = 200; // number of recent residuals to keep per series
const DBSCAN_EPS = 0.5; // distance threshold for clustering residuals
const DBSCAN_MIN_POINTS = 2; // minimum points to form a cluster

// ---------- Types ----------
interface IngestMessage {
  seriesId: string;
  timestamp: number; // epoch ms
  value: number;
}

interface AnomalyGroup {
  groupId: string;
  seriesIds: string[];
  centroid: number;
}

interface OutgoingMessage {
  type: 'anomalyGroups';
  groups: AnomalyGroup[];
}

// ---------- Kalman Filter ----------
class KalmanFilter1D {
  // State estimate (x̂) and error covariance (P)
  private estimate: number;
  private errorCovariance: number;
  private readonly processVariance: number; // Q
  private readonly measurementVariance: number; // R

  constructor(initialValue: number, processVariance = 1e-5, measurementVariance = 0.01) {
    this.estimate = initialValue;
    this.errorCovariance = 1;
    this.processVariance = processVariance;
    this.measurementVariance = measurementVariance;
  }

  /**
   * Predict step: x̂₋ = x̂₊ (no control input)
   * P₋ = P₊ + Q
   */
  private predict(): void {
    this.errorCovariance += this.processVariance;
  }

  /**
   * Update step with measurement z
   * K = P₋ / (P₋ + R)
   * x̂₊ = x̂₋ + K (z - x̂₋)
   * P₊ = (1 - K) P₋
   */
  public update(measurement: number): { prediction: number; residual: number } {
    this.predict();

    const kalmanGain = this.errorCovariance / (this.errorCovariance + this.measurementVariance);
    const prediction = this.estimate;
    const residual = measurement - prediction;

    this.estimate = prediction + kalmanGain * residual;
    this.errorCovariance = (1 - kalmanGain) * this.errorCovariance;

    return { prediction, residual };
  }

  public getCurrentEstimate(): number {
    return this.estimate;
  }
}

// ---------- Rate Limiter ----------
class TokenBucket {
  private tokens: number;
  private lastRefill: number;
  private readonly capacity: number;
  private readonly refillRate: number; // tokens per ms

  constructor(capacity: number, intervalMs: number) {
    this.capacity = capacity;
    this.tokens = capacity;
    this.refillRate = capacity / intervalMs;
    this.lastRefill = Date.now();
  }

  private refill(): void {
    const now = Date.now();
    const elapsed = now - this.lastRefill;
    const added = elapsed * this.refillRate;
    this.tokens = Math.min(this.capacity, this.tokens + added);
    this.lastRefill = now;
  }

  public tryRemoveToken(): boolean {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }
}

// ---------- Detection Service ----------
export class DetectionService {
  private httpServer: http.Server;
  private wss: WebSocketServer;
  private seriesFilters: Map<string, KalmanFilter1D>;
  private residualBuffers: Map<string, number[]>;
  private clientRateLimiters: Map<string, TokenBucket>;

  constructor() {
    this.httpServer = http.createServer();
    this.wss = new WebSocketServer({ noServer: true });
    this.seriesFilters = new Map();
    this.residualBuffers = new Map();
    this.clientRateLimiters = new Map();

    this.setupHttpUpgrade();
    this.setupWebSocketHandlers();
  }

  private setupHttpUpgrade(): void {
    this.httpServer.on('upgrade', (request, socket, head) => {
      const parsedUrl = url.parse(request.url || '', true);
      const token = (parsedUrl.query.token as string) || this.extractTokenFromHeader(request.headers);
      if (!token) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      try {
        const payload = jwt.verify(token, JWT_SECRET) as { sub: string };
        // Attach user identifier to request for later use
        (request as any).userId = payload.sub;
        this.wss.handleUpgrade(request, socket, head, (ws) => {
          this.wss.emit('connection', ws, request);
        });
      } catch (err) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
      }
    });
  }

  private extractTokenFromHeader(headers: http.IncomingHttpHeaders): string | undefined {
    const auth = headers['sec-websocket-protocol'];
    if (typeof auth === 'string') {
      // Expect format: "jwt, <token>"
      const parts = auth.split(',').map((p) => p.trim());
      if (parts.length === 2 && parts[0] === 'jwt') {
        return parts[1];
      }
    }
    return undefined;
  }

  private setupWebSocketHandlers(): void {
    this.wss.on('connection', (ws: WebSocket, request: http.IncomingMessage) => {
      const userId = (request as any).userId as string;
      const clientId = this.generateClientId(ws);
      this.clientRateLimiters.set(clientId, new TokenBucket(MAX_MESSAGES_PER_INTERVAL, RATE_LIMIT_INTERVAL_MS));

      ws.on('message', (data: WebSocket.Data) => {
        if (!this.clientRateLimiters.get(clientId)!.tryRemoveToken()) {
          ws.send(JSON.stringify({ error: 'Rate limit exceeded' }));
          return;
        }

        let msg: unknown;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          ws.send(JSON.stringify({ error: 'Invalid JSON format' }));
          return;
        }

        if (!this.isValidIngestMessage(msg)) {
          ws.send(JSON.stringify({ error: 'Invalid message schema' }));
          return;
        }

        const ingestMsg = msg as IngestMessage;
        this.processIngestMessage