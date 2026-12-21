import express, { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { Queue, QueueScheduler, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { spawn } from 'child_process';
import { DBSCAN } from 'ml-dbscan';
import { body, validationResult } from 'express-validator';

// ---------- Configuration ----------
const JWT_SECRET = process.env.JWT_SECRET || 'your_jwt_secret';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const FORECAST_SCRIPT = process.env.FORECAST_SCRIPT || 'forecast.py';
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// ---------- Redis & BullMQ ----------
const connection = new IORedis(REDIS_URL);
const resultQueue = new Queue('pipeline-results', { connection });
new QueueScheduler('pipeline-results', { connection });

// ---------- Express App ----------
const app = express();
app.use(express.json());

// ---------- Rate Limiting ----------
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // limit each IP to 30 requests per windowMs
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api/', apiLimiter);

// ---------- JWT Middleware ----------
interface AuthenticatedRequest extends Request {
  user?: string | JwtPayload;
}
function authenticateJWT(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid token' });
  }
}

// ---------- Kalman Filter (1D) ----------
class KalmanFilter {
  // State estimate (x̂) and error covariance (P)
  private x: number;
  private p: number;
  private readonly q: number; // Process noise covariance
  private readonly r: number; // Measurement noise covariance

  constructor(initialEstimate = 0, initialErrorCov = 1, processNoise = 1e-5, measurementNoise = 0.01) {
    this.x = initialEstimate;
    this.p = initialErrorCov;
    this.q = processNoise;
    this.r = measurementNoise;
  }

  /**
   * Apply one measurement update.
   * @param measurement z_k
   * @returns filtered value
   *
   * Predict:
   *   x̂⁻ = x̂_{k-1}
   *   P⁻ = P_{k-1} + Q
   *
   * Update:
   *   K = P⁻ / (P⁻ + R)
   *   x̂ = x̂⁻ + K (z_k - x̂⁻)
   *   P = (1 - K) P⁻
   */
  update(measurement: number): number {
    // Predict
    const xPred = this.x;
    const pPred = this.p + this.q;

    // Update
    const k = pPred / (pPred + this.r);
    this.x = xPred + k * (measurement - xPred);
    this.p = (1 - k) * pPred;

    return this.x;
  }

  filterSeries(series: number[]): number[] {
    return series.map((v) => this.update(v));
  }
}

// ---------- DBSCAN Clustering ----------
interface ClusterResult {
  clusters: number[][]; // array of point indices per cluster
  noise: number[]; // indices of noise points
}

/**
 * Run DBSCAN on 2D points.
 * @param points Array of [x, y] coordinates.
 * @param eps Neighborhood radius.
 * @param minPts Minimum points to form a cluster.
 * @returns clusters and noise indices.
 */
function runDBSCAN(points: number[][], eps = 0.5, minPts = 5): ClusterResult {
  const dbscan = new DBSCAN();
  const labels = dbscan.run(points, eps, minPts);
  const clustersMap: Map<number, number[]> = new Map();
  const noise: number[] = [];

  labels.forEach((label, idx) => {
    if (label === -1) {
      noise.push(idx);
    } else {
      if (!clustersMap.has(label)) clustersMap.set(label, []);
      clustersMap.get(label)!.push(idx);
    }
  });

  return {
    clusters: Array.from(clustersMap.values()),
    noise,
  };
}

// ---------- Forecasting Engine ----------
/**
 * Calls external Python forecasting script.
 * Expects script to read JSON from stdin and output JSON to stdout.
 * @param data Input data for forecasting.
 * @returns Forecast result parsed from JSON.
 */
function triggerForecastEngine(data: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const py = spawn('python', [FORECAST_SCRIPT]);

    let stdout = '';
    let stderr = '';

    py.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    py.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    py.on('close', (code) => {
      if (code !== 0) {
        return reject(new Error(`Forecast script exited with code ${code}: ${stderr}`));
      }
      try {
        const result = JSON.parse(stdout);
        resolve(result);
      } catch (e) {
        reject(new Error(`Failed to parse forecast output: ${e}`));
      }
    });

    // Send input data
    py.stdin.write(JSON.stringify(data));
    py.stdin.end();
  });
}

// ---------- Orchestrator Service ----------
class PipelineOrchestrator {
  /**
   * Process a batch of time‑series data.
   * @param batch Array of numeric observations.
   */
  async processBatch(batch: number[]): Promise<any> {
    // 1. Kalman filter
    const kalman = new KalmanFilter();
    const filtered = kalman.filterSeries(batch);

    // 2. Prepare points for DBSCAN (e.g., index vs value)
    const points = filtered.map((v, i) => [i, v]);

    // 3. DBSCAN clustering
    const clustering = runDBSCAN(points, 3, 3); // eps & minPts tuned for demo

    // 4. Forecasting (use filtered series as input)
    const forecastResult = await triggerForecastEngine({ series: filtered });

    // 5. Assemble result
    const result = {
      filteredSeries: filtered,
      clustering,
      forecast: forecastResult,
    };

    // 6. Queue result for downstream processing
    await resultQueue.add('pipeline-result', result, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    });

    return result;
  }
}

// ---------- Validation ----------
const batchValidator = [
  body('batch')
    .isArray({ min: 1 })
    .withMessage('batch must be a non‑empty array')
    .custom((arr) => arr.every((v) => typeof v === 'number' && !isNaN(v)))
    .withMessage('batch must contain only numbers'),
];

// ---------- Route ----------
app.post(
  '/api/pipeline',
  authenticateJWT,
  batchValidator,
  async (req: AuthenticatedRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty