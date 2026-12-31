import express, { Request, Response, NextFunction, Router } from 'express';
import { body, validationResult } from 'express-validator';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { Queue, QueueScheduler, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { KalmanFilter } from './kalmanFilter'; // Assume existing implementation
import { BayesianInference } from './bayesianInference'; // Assume existing implementation
import { v4 as uuidv4 } from 'uuid';
import dotenv from 'dotenv';

dotenv.config();

/**
 * Environment variables
 */
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is required');
}
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const QUEUE_NAME = process.env.ANOMALY_QUEUE_NAME || 'anomaly-results';

/**
 * Initialize Redis connection and BullMQ queue
 */
const connection = new IORedis(REDIS_URL);
const anomalyQueue = new Queue(QUEUE_NAME, { connection });
const queueScheduler = new QueueScheduler(QUEUE_NAME, { connection });
/* Worker is optional; defined elsewhere if needed */

/**
 * Middleware to verify JWT token.
 * Expected Authorization header: "Bearer <token>"
 */
function authenticateJwt(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }

  const tokenMatch = authHeader.match(/^Bearer (.+)$/);
  if (!tokenMatch) {
    return res.status(401).json({ error: 'Invalid Authorization format' });
  }

  const token = tokenMatch[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
    // Attach payload to request for downstream use if needed
    (req as any).user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/**
 * Validation chain for incoming sensor data.
 * - sensorId: non‑empty string
 * - readings: array of numbers, at least one element
 */
const sensorDataValidator = [
  body('sensorId')
    .exists({ checkFalsy: true })
    .withMessage('sensorId is required')
    .isString()
    .withMessage('sensorId must be a string')
    .trim(),
  body('readings')
    .exists()
    .withMessage('readings array is required')
    .isArray({ min: 1 })
    .withMessage('readings must be a non‑empty array')
    .custom((arr) => arr.every((v: any) => typeof v === 'number' && !Number.isNaN(v)))
    .withMessage('readings must contain only valid numbers')
];

/**
 * Core service class handling the orchestration.
 */
class OrchestratorService {
  private kalmanFilter: KalmanFilter;
  private bayesianInference: BayesianInference;

  constructor() {
    this.kalmanFilter = new KalmanFilter();
    this.bayesianInference = new BayesianInference();
  }

  /**
   * Process incoming sensor data:
   * 1. Apply Kalman filter to smooth the readings.
   * 2. Compute anomaly score using Bayesian inference.
   * 3. Enqueue the result for async downstream processing.
   *
   * @param sensorId Unique identifier of the sensor.
   * @param readings Raw numeric readings from the sensor.
   * @returns Promise resolving to the anomaly score.
   */
  async processSensorData(sensorId: string, readings: number[]): Promise<number> {
    // Apply Kalman filter
    // The Kalman filter reduces noise: x̂ₖ = A·x̂ₖ₋₁ + B·uₖ + K·(zₖ - H·x̂ₖ₋₁)
    const filtered = this.kalmanFilter.filter(readings);

    // Bayesian inference for anomaly scoring
    // Score = P(anomaly | data) ∝ P(data | anomaly)·P(anomaly)
    const score = this.bayesianInference.score(filtered);

    // Prepare payload for the queue
    const jobPayload = {
      id: uuidv4(),
      sensorId,
      timestamp: new Date().toISOString(),
      rawReadings: readings,
      filteredReadings: filtered,
      anomalyScore: score
    };

    // Enqueue job; retry up to 3 times with exponential backoff
    await anomalyQueue.add('process-anomaly', jobPayload, {
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 1000
      },
      removeOnComplete: true,
      removeOnFail: false
    });

    return score;
  }
}

/**
 * Express router exposing the JWT‑protected endpoint.
 */
const router: Router = express.Router();
const orchestrator = new OrchestratorService();

router.post(
  '/api/anomaly',
  authenticateJwt,
  sensorDataValidator,
  async (req: Request, res: Response) => {
    // Validate request body
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { sensorId, readings } = req.body as { sensorId: string; readings: number[] };

    try {
      const score = await orchestrator.processSensorData(sensorId, readings);
      return res.status(200).json({
        sensorId,
        anomalyScore: score,
        message: 'Anomaly score computed and queued for further processing'
      });
    } catch (err) {
      console.error('Error processing sensor data:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export default router;