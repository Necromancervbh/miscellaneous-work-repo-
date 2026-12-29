import { WebSocketServer, WebSocket } from 'ws';
import { EventEmitter } from 'events';
import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';

/**
 * Simple 1‑dimensional Kalman filter.
 *
 * State equation:      xₖ = xₖ₋₁          (process model, no control input)
 * Covariance equation: Pₖ = Pₖ₋₁ + Q      (process noise Q)
 * Measurement update:
 *   Kₖ = Pₖ / (Pₖ + R)                (Kalman gain)
 *   xₖ = xₖ + Kₖ (zₖ - xₖ)            (update with measurement zₖ)
 *   Pₖ = (1 - Kₖ) Pₖ                  (update covariance)
 */
class KalmanFilter1D {
  private x: number; // estimated value
  private p: number; // estimated error covariance
  private readonly q: number; // process variance
  private readonly r: number; // measurement variance
  private initialized: boolean = false;

  constructor(processVariance: number = 1e-5, measurementVariance: number = 1e-2) {
    this.q = processVariance;
    this.r = measurementVariance;
    this.x = 0;
    this.p = 1;
  }

  /**
   * Feed a new measurement into the filter.
   * @param measurement The observed value.
   * @returns The filtered estimate.
   */
  public update(measurement: number): number {
    if (!this.initialized) {
      // First measurement initializes the state.
      this.x = measurement;
      this.p = 1;
      this.initialized = true;
      return this.x;
    }

    // Predict step (no control input, state unchanged)
    this.p = this.p + this.q; // Pₖ|ₖ₋₁

    // Update step
    const k = this.p / (this.p + this.r); // Kalman gain Kₖ
    this.x = this.x + k * (measurement - this.x);
    this.p = (1 - k) * this.p;

    return this.x;
  }

  /**
   * Predict the next value without a new measurement.
   * Useful for anomaly detection before the update.
   */
  public predict(): number {
    return this.x;
  }
}

/**
 * Simple async task queue with configurable concurrency.
 */
class AsyncTaskQueue {
  private readonly concurrency: number;
  private running: number = 0;
  private readonly queue: (() => Promise<void>)[] = [];

  constructor(concurrency: number = 1) {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new Error('Concurrency must be a positive integer');
    }
    this.concurrency = concurrency;
  }

  /**
   * Enqueue a task.
   * @param task An async function returning a Promise.
   */
  public enqueue(task: () => Promise<void>): void {
    this.queue.push(task);
    this.processNext();
  }

  private async processNext(): Promise<void> {
    if (this.running >= this.concurrency) {
      return;
    }
    const task = this.queue.shift();
    if (!task) {
      return;
    }
    this.running++;
    try {
      await task();
    } catch (err) {
      // Swallow errors to keep queue alive; real implementation could emit an event.
      console.error('Task queue error:', err);
    } finally {
      this.running--;
      this.processNext();
    }
  }

  /**
   * Drain the queue (wait until all pending tasks finish).
   */
  public async drain(): Promise<void> {
    while (this.running > 0 || this.queue.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

/** Types for incoming messages */
interface TimeSeriesMessage {
  streamId: string;
  timestamp: number; // epoch ms
  value: number;
}

/** Types for outgoing anomaly alerts */
interface AnomalyAlert {
  type: 'anomaly';
  streamId: string;
  timestamp: number;
  observed: number;
  predicted: number;
  deviation: number;
}

/** Options for the RealtimeService */
export interface RealtimeServiceOptions {
  /** HTTP port for the WebSocket server */
  port?: number;
  /** Threshold for absolute deviation to trigger an anomaly */
  anomalyThreshold?: number;
  /** Concurrency for persistence queue */
  persistenceConcurrency?: number;
  /** Function that persists a validated TimeSeriesMessage */
  persistenceHandler: (msg: TimeSeriesMessage) => Promise<void>;
}

/**
 * Core service that handles WebSocket connections, runs per‑stream Kalman filters,
 * emits anomaly alerts, and persists raw data asynchronously.
 */
export class RealtimeService {
  private readonly wss: WebSocketServer;
  private readonly httpServer: HttpServer;
  private readonly filters: Map<string, KalmanFilter1D> = new Map();
  private readonly taskQueue: AsyncTaskQueue;
  private readonly anomalyThreshold: number;
  private readonly persistenceHandler: (msg: TimeSeriesMessage) => Promise<void>;
  private readonly emitter = new EventEmitter();

  constructor(options: RealtimeServiceOptions) {
    const port = options.port ?? 8080;
    this.anomalyThreshold = options.anomalyThreshold ?? 3; // default 3 units
    this.taskQueue = new AsyncTaskQueue(options.persistenceConcurrency ?? 2);
    this.persistenceHandler = options.persistenceHandler;

    this.httpServer = createServer();
    this.wss = new WebSocketServer({ server: this.httpServer });

    this.wss.on('connection', (ws: WebSocket) => this.handleConnection(ws));
    this.wss.on('error', (err) => console.error('WebSocket server error:', err));

    this.httpServer.listen(port, () => {
      const address = this.httpServer.address() as AddressInfo;
      console.info(`RealtimeService listening on port ${address.port}`);
    });
  }

  /** Gracefully shut down the service */
  public async stop(): Promise<void> {
    this.wss.close();
    this.httpServer.close();
    await this.taskQueue.drain();
    this.emitter.removeAllListeners();
  }

  /** Broadcast a JSON‑serializable payload to all connected clients */
  private broadcast(payload: unknown): void {
    const data = JSON.stringify(payload);
    this.wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(data);
      }
    });
  }

  /** Handle a new client connection */
  private handleConnection(ws: WebSocket): void {
    ws.on('message', (data) => this.handleMessage(ws, data));
    ws.on('error', (err) => console.error('WebSocket client error:', err));
    ws.on('close', () => {
      // No per‑client cleanup required for this service.
    });
  }

  /** Validate and parse incoming messages */
  private parseMessage(raw: WebSocket.Data): TimeSeriesMessage | null {
    if (typeof raw !== 'string' && !(raw instanceof Buffer)) {
      console.warn('Unsupported message type');
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString());
    } catch (err) {
      console.warn('Failed to parse JSON:', err);
      return null;
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as any).streamId !== 'string' ||
      typeof (