import express, { Request, Response, NextFunction, Router } from 'express';
import jwt from 'jsonwebtoken';
import LRUCache from 'lru-cache';
import { Queue, QueueScheduler, Worker, Job } from 'bullmq';
import { DBSCAN } from 'density-clustering';
import crypto from 'crypto';
import { config } from 'dotenv';

// Load environment variables
config();

const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const CACHE_MAX_ITEMS = Number(process.env.CACHE_MAX_ITEMS) || 500;
const CACHE_MAX_AGE_MS = Number(process.env.CACHE_MAX_AGE_MS) || 5 * 60 * 1000; // 5 minutes
const BATCH_SIZE_THRESHOLD = Number(process.env.BATCH_SIZE_THRESHOLD) || 1000;
const DBSCAN_EPS = Number(process.env.DBSCAN_EPS) || 0.5;
const DBSCAN_MIN_POINTS = Number(process.env.DBSCAN_MIN_POINTS) || 5;

// ---------- Types ----------
interface TimeSeriesPoint {
  timestamp: number; // Unix epoch ms
  value: number;
}

interface DetectResponse {
  smoothed: TimeSeriesPoint[];
  anomalies: TimeSeriesPoint[];
  cached: boolean;
}

// ---------- JWT Middleware ----------
function jwtAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers['authorization'];
  if (!authHeader) {
    res.status(401).json({ error: 'Missing Authorization header' });
    return;
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    res.status(401).json({ error: 'Malformed Authorization header' });
    return;
  }

  jwt.verify(token, JWT_SECRET, (err, _decoded) => {
    if (err) {
      res.status(401).json({ error: 'Invalid token' });
      return;
    }
    next();
  });
}

// ---------- LRU Cache ----------
const resultCache = new LRUCache<string, DetectResponse>({
  max: CACHE_MAX_ITEMS,
  ttl: CACHE_MAX_AGE_MS,
});

// ---------- BullMQ Queue ----------
const queueName = 'ml-batch-jobs';
const queue = new Queue(queueName, { connection: { url: REDIS_URL } });
const queueScheduler = new QueueScheduler(queueName, { connection: { url: REDIS_URL } });

// Optional: Worker to process heavy jobs (could be in separate service)
new Worker(
  queueName,
  async (job: Job) => {
    const series: TimeSeriesPoint[] = job.data.series;
    const result = await processSeries(series);
    // In a real system, you would store the result somewhere accessible.
    console.log(`Processed batch job ${job.id}`);
    return result;
  },
  { connection: { url: REDIS_URL } }
);

// ---------- Helper Functions ----------
/**
 * Generates a deterministic hash for a time‑series payload.
 * Uses SHA‑256 over the JSON string representation.
 */
function hashSeries(series: TimeSeriesPoint[]): string {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(series));
  return hash.digest('hex');
}

/**
 * Simple 1‑D Kalman filter for smoothing.
 * Equations:
 *   predict:   x̂ₖ|ₖ₋₁ = x̂ₖ₋₁
 *   predict:   Pₖ|ₖ₋₁ = Pₖ₋₁ + Q
 *   update:    Kₖ = Pₖ|ₖ₋₁ / (Pₖ|ₖ₋₁ + R)
 *   update:    x̂ₖ = x̂ₖ|ₖ₋₁ + Kₖ (zₖ - x̂ₖ|ₖ₋₁)
 *   update:    Pₖ = (1 - Kₖ) Pₖ|ₖ₋₁
 *
 * Q = process variance, R = measurement variance.
 */
function kalmanSmooth(series: TimeSeriesPoint[], Q = 1e-5, R = 0.01): TimeSeriesPoint[] {
  if (series.length === 0) return [];

  let xEst = series[0].value; // initial estimate
  let pEst = 1; // initial error covariance

  const smoothed: TimeSeriesPoint[] = [];

  for (const point of series) {
    // Predict
    const xPred = xEst;
    const pPred = pEst + Q;

    // Update
    const K = pPred / (pPred + R);
    xEst = xPred + K * (point.value - xPred);
    pEst = (1 - K) * pPred;

    smoothed.push({ timestamp: point.timestamp, value: xEst });
  }

  return smoothed;
}

/**
 * Applies DBSCAN clustering on the smoothed series.
 * Returns points classified as noise (anomalies).
 */
function detectAnomalies(smoothed: TimeSeriesPoint[]): TimeSeriesPoint[] {
  if (smoothed.length === 0) return [];

  // DBSCAN expects an array of points in N‑dimensional space.
  // We'll use [timestamp, value] as 2‑D points.
  const data = smoothed.map(p => [p.timestamp, p.value]);

  const dbscan = new DBSCAN();
  const clusters = dbscan.run(data, DBSCAN_EPS, DBSCAN_MIN_POINTS);

  // Flatten clustered indices
  const clusteredIdx = new Set<number>();
  for (const cluster of clusters) {
    for (const idx of cluster) {
      clusteredIdx.add(idx);
    }
  }

  // Points not in any cluster are anomalies (noise)
  const anomalies: TimeSeriesPoint[] = [];
  for (let i = 0; i < smoothed.length; i++) {
    if (!clusteredIdx.has(i)) {
      anomalies.push(smoothed[i]);
    }
  }

  return anomalies;
}

/**
 * Full processing pipeline: smoothing + anomaly detection.
 */
async function processSeries(series: TimeSeriesPoint[]): Promise<DetectResponse> {
  const smoothed = kalmanSmooth(series);
  const anomalies = detectAnomalies(smoothed);
  return { smoothed, anomalies, cached: false };
}

/**
 * Validates the incoming payload.
 * Throws an Error with a descriptive message if validation fails.
 */
function validatePayload(body: any): TimeSeriesPoint[] {
  if (!body || typeof body !== 'object') {
    throw new Error('Request body must be a JSON object');
  }

  if (!Array.isArray(body.series)) {
    throw new Error('`series` field must be an array');
  }

  const series: any[] = body.series;
  if (series.length === 0) {
    throw new Error('`series` array must contain at least one element');
  }

  const validated: TimeSeriesPoint[] = series.map((item, idx) => {
    if (typeof item !== 'object' || item === null) {
      throw new Error(`Series item at index ${idx} must be an object`);
    }
    const { timestamp, value } = item;
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
      throw new Error(`Invalid timestamp at index ${idx}`);
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`Invalid value at index ${idx}`);
    }
    return { timestamp, value };
  });

  // Ensure timestamps are monotonic increasing