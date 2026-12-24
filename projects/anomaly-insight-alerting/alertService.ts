import express, { Request, Response, NextFunction, Router } from 'express';
import jwt from 'jsonwebtoken';
import fetch from 'node-fetch';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { body, param, validationResult } from 'express-validator';
import { v4 as uuidv4 } from 'uuid';

// ---------- Types ----------
interface Anomaly {
  id: string;
  timestamp: string; // ISO string
  score: number; // 0..1
  metadata?: Record<string, any>;
}

interface Destination {
  id: string;
  type: 'email' | 'webhook';
  config: Record<string, any>;
}

interface AlertRule {
  id: string;
  name: string;
  // Prior probability of an anomaly being true (0..1)
  prior: number;
  // Bayesian posterior threshold to trigger an alert (0..1)
  posteriorThreshold: number;
  destinationIds: string[];
  active: boolean;
}

// ---------- In‑memory Store ----------
const rulesStore = new Map<string, AlertRule>();
const destinationsStore = new Map<string, Destination>();

// ---------- Environment ----------
const {
  ANALYTICS_API_URL = '',
  ANALYTICS_API_KEY = '',
  JWT_SECRET = '',
  BULLMQ_REDIS_URL = '',
  FETCH_INTERVAL_MS = '60000',
} = process.env;

if (!ANALYTICS_API_URL) throw new Error('ANALYTICS_API_URL is required');
if (!ANALYTICS_API_KEY) throw new Error('ANALYTICS_API_KEY is required');
if (!JWT_SECRET) throw new Error('JWT_SECRET is required');
if (!BULLMQ_REDIS_URL) throw new Error('BULLMQ_REDIS_URL is required');

// ---------- Redis & Queue ----------
const connection = new IORedis(BULLMQ_REDIS_URL);
const alertQueue = new Queue('alertQueue', { connection });

// ---------- JWT Middleware ----------
function authenticateJWT(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    // Attach payload to request for downstream use if needed
    (req as any).user = payload;
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid token' });
  }
}

// ---------- Validation Helper ----------
function handleValidationErrors(req: Request, res: Response, next: NextFunction) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
}

// ---------- Bayesian Thresholding ----------
/**
 * Compute posterior probability using Bayes theorem.
 * posterior = (likelihood * prior) / ((likelihood * prior) + ((1 - likelihood) * (1 - prior)))
 * where likelihood is the anomaly score (interpreted as P(score|anomaly)).
 */
function computePosterior(score: number, prior: number): number {
  const likelihood = Math.min(Math.max(score, 0), 1);
  const numerator = likelihood * prior;
  const denominator = numerator + (1 - likelihood) * (1 - prior);
  if (denominator === 0) return 0;
  return numerator / denominator;
}

// ---------- Alert Service ----------
class AlertService {
  private fetchInterval: NodeJS.Timeout | null = null;

  start() {
    const intervalMs = Number(FETCH_INTERVAL_MS);
    this.fetchAndProcess(); // immediate first run
    this.fetchInterval = setInterval(() => this.fetchAndProcess(), intervalMs);
  }

  stop() {
    if (this.fetchInterval) clearInterval(this.fetchInterval);
    this.fetchInterval = null;
  }

  private async fetchAndProcess() {
    try {
      const anomalies = await this.fetchAnomalies();
      await this.processAnomalies(anomalies);
    } catch (err) {
      console.error('Error in fetchAndProcess:', err);
    }
  }

  private async fetchAnomalies(): Promise<Anomaly[]> {
    const response = await fetch(`${ANALYTICS_API_URL}/anomalies`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${ANALYTICS_API_KEY}`,
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Analytics API error ${response.status}: ${text}`);
    }

    const data = (await response.json()) as any;
    if (!Array.isArray(data.anomalies)) {
      throw new Error('Invalid response format from analytics API');
    }

    // Map to Anomaly type with validation
    const anomalies: Anomaly[] = data.anomalies.map((a: any) => ({
      id: String(a.id),
      timestamp: String(a.timestamp),
      score: Number(a.score),
      metadata: a.metadata ?? {},
    }));
    return anomalies;
  }

  private async processAnomalies(anomalies: Anomaly[]) {
    for (const anomaly of anomalies) {
      for (const rule of rulesStore.values()) {
        if (!rule.active) continue;
        const posterior = computePosterior(anomaly.score, rule.prior);
        if (posterior >= rule.posteriorThreshold) {
          await this.enqueueAlertJob(anomaly, rule);
        }
      }
    }
  }

  private async enqueueAlertJob(anomaly: Anomaly, rule: AlertRule) {
    const jobData = {
      anomaly,
      ruleId: rule.id,
      destinationIds: rule.destinationIds,
    };
    await alertQueue.add('alert', jobData, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    });
  }
}

// ---------- Express Router ----------
const router: Router = express.Router();
router.use(express.json());
router.use(authenticateJWT);

// ----- Alert Rules Endpoints -----
router.get(
  '/rules',
  (req: Request, res: Response) => {
    const rules = Array.from(rulesStore.values());
    res.json(rules);
  }
);

router.post(
  '/rules',
  body('name').isString().notEmpty(),
  body('prior').isFloat({ min: 0, max: 1 }),
  body('posteriorThreshold').isFloat({ min: 0, max: 1 }),
  body('destinationIds').isArray(),
  body('active').isBoolean(),
  handleValidationErrors,
  (req: Request, res: Response) => {
    const { name, prior, posteriorThreshold, destinationIds, active } = req.body;
    const id = uuidv4();
    const rule: AlertRule = {
      id,
      name,
      prior,
      posteriorThreshold,
      destinationIds,
      active,
    };
    rulesStore.set(id, rule);
    res.status(201).json(rule);
  }
);

router.put(
  '/rules/:id',
  param('id').isUUID(),
  body('name').optional().isString().notEmpty(),
  body('prior').optional().isFloat({ min: 0, max: 1 }),
  body('