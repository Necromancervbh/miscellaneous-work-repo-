import express, { Request, Response, NextFunction, Router } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { DBSCAN } from 'ml-dbscan';
import bodyParser from 'body-parser';
import { v4 as uuidv4 } from 'uuid';

// ---------- Configuration ----------
const JWT_SECRET = process.env.JWT_SECRET || 'your_jwt_secret';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const ANALYTICS_QUEUE_NAME = 'analytics';

// ---------- Types ----------
interface AuthenticatedRequest extends Request {
  user?: { id: string };
}

interface DataPoint {
  timestamp: number; // Unix epoch ms
  value: number;
}

interface AnalyticsResult {
  smoothed: DataPoint[];
  clusters: number[][]; // each cluster is array of indices into smoothed array
}

// ---------- In‑memory store for results ----------
const resultsStore = new Map<string, { status: 'pending' | 'completed' | 'failed'; result?: AnalyticsResult; error?: string }>();

// ---------- JWT Middleware ----------
function jwtAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header' });
  }
  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
    if (!payload.sub) {
      throw new Error('Token missing subject');
    }
    req.user = { id: String(payload.sub) };
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// ---------- Rate Limiting ----------
const userRateLimiter = rateLimit({
  windowMs: 60_000, // 1 minute
  max: 30, // max 30 requests per minute per user
  keyGenerator: (req: AuthenticatedRequest) => req.user?.id || req.ip,
  handler: (req, res) => {
    res.status(429).json({ error: 'Too many requests, please try again later.' });
  },
});

// ---------- Kalman Filter ----------
/**
 * Simple 1‑D Kalman filter.
 * Equations:
 *   predict:   x̂ₖ|ₖ₋₁ = x̂ₖ₋₁
 *   predict:   Pₖ|ₖ₋₁ = Pₖ₋₁ + Q
 *   update:    Kₖ = Pₖ|ₖ₋₁ / (Pₖ|ₖ₋₁ + R)
 *   update:    x̂ₖ = x̂ₖ|ₖ₋₁ + Kₖ (zₖ - x̂ₖ|ₖ₋₁)
 *   update:    Pₖ = (1 - Kₖ) Pₖ|ₖ₋₁
 * Q = process variance, R = measurement variance.
 */
function kalmanFilter(data: DataPoint[], q = 1e-5, r = 0.01): DataPoint[] {
  if (data.length === 0) return [];

  let x = data[0].value; // initial estimate
  let p = 1; // initial error covariance

  const smoothed: DataPoint[] = [];

  for (const point of data) {
    // Predict
    const pPrior = p + q;

    // Update
    const k = pPrior / (pPrior + r);
    x = x + k * (point.value - x);
    p = (1 - k) * pPrior;

    smoothed.push({ timestamp: point.timestamp, value: x });
  }

  return smoothed;
}

// ---------- DBSCAN ----------
/**
 * Perform DBSCAN clustering on 2‑D points (timestamp, value).
 * eps: maximum distance between two samples for them to be considered as in the same neighborhood.
 * minPoints: minimum number of points to form a dense region.
 */
function dbscanCluster(data: DataPoint[], eps = 5000, minPoints = 3): number[][] {
  // Transform DataPoint to numeric array for ml-dbscan
  const points = data.map(p => [p.timestamp, p.value]);

  const dbscan = new DBSCAN();
  const clusters = dbscan.run(points, eps, minPoints);

  // dbscan.run returns array of clusters, each cluster is array of point indices.
  return clusters;
}

// ---------- Queue Setup ----------
const connection = new IORedis(REDIS_URL);
const analyticsQueue = new Queue(ANALYTICS_QUEUE_NAME, { connection });

const analyticsWorker = new Worker(
  ANALYTICS_QUEUE_NAME,
  async (job: Job) => {
    const { dataPoints, jobId } = job.data as { dataPoints: DataPoint[]; jobId: string };
    try {
      // Step 1: Kalman smoothing
      const smoothed = kalmanFilter(dataPoints);

      // Step 2: DBSCAN clustering
      const clusters = dbscanCluster(smoothed);

      const result: AnalyticsResult = { smoothed, clusters };
      resultsStore.set(jobId, { status: 'completed', result });
    } catch (err: any) {
      resultsStore.set(jobId, { status: 'failed', error: err.message ?? 'Unknown error' });
    }
  },
  { connection }
);

analyticsWorker.on('failed', (job, err) => {
  const jobId = job?.data?.jobId;
  if (jobId) {
    resultsStore.set(jobId, { status: 'failed', error: err.message });
  }
});

// ---------- Express Router ----------
const router: Router = express.Router();

// Apply middlewares
router.use(bodyParser.json({ limit: '1mb' }));
router.use(jwtAuth);
router.use(userRateLimiter);

// POST /anomalies/stream
router.post('/anomalies/stream', async (req: AuthenticatedRequest, res: Response) => {
  const payload = req.body;
  if (!Array.isArray(payload)) {
    return res.status(400).json({ error: 'Payload must be an array of data points' });
  }

  const dataPoints: DataPoint[] = [];
  for (const item of payload) {
    if (typeof item.timestamp !== 'number' || typeof item.value !== 'number') {
      return res.status(400).json({ error: 'Each data point must contain numeric timestamp and value' });
    }
    dataPoints.push({ timestamp: item.timestamp, value: item.value });
  }

  if (dataPoints.length === 0) {
    return res.status(400