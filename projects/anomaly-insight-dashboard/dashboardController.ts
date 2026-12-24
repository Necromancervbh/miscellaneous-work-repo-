import express, { Request, Response, NextFunction, Router } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import LRUCache from 'lru-cache';
import Bull, { Queue } from 'bull';
import { analyticsService } from './services/analyticsService';
import { trainerService } from './services/trainerService';
import { explainerService } from './services/explainerService';

// ---------- Configuration ----------
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';
const ANALYTICS_CACHE_MAX_ITEMS = 500; // maximum number of cached analytics results
const ANALYTICS_CACHE_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes
const RATE_LIMIT_MAX_REQUESTS = 60; // max requests per window
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute

// ---------- LRU Cache for Analytics ----------
const analyticsCache = new LRUCache<string, any>({
  max: ANALYTICS_CACHE_MAX_ITEMS,
  ttl: ANALYTICS_CACHE_MAX_AGE_MS,
});

// ---------- Bull Queue for Training Jobs ----------
const trainingQueue: Queue = new Bull('trainingQueue', {
  redis: {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: Number(process.env.REDIS_PORT) || 6379,
  },
});

// ---------- Types ----------
interface AuthenticatedRequest extends Request {
  userId?: string;
}

// ---------- Middleware: JWT Authentication ----------
function authenticateJwt(req: AuthenticatedRequest, res: Response, next: NextFunction) {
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
    req.userId = String(payload.sub);
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// ---------- Middleware: Per‑User Rate Limiting ----------
type RateLimitRecord = {
  tokens: number;
  lastRefill: number;
};

const rateLimitMap = new Map<string, RateLimitRecord>();

function rateLimiter(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const userId = req.userId!;
  const now = Date.now();

  let record = rateLimitMap.get(userId);
  if (!record) {
    record = { tokens: RATE_LIMIT_MAX_REQUESTS, lastRefill: now };
    rateLimitMap.set(userId, record);
  }

  // Refill tokens based on elapsed time
  const elapsed = now - record.lastRefill;
  const tokensToAdd = Math.floor((elapsed / RATE_LIMIT_WINDOW_MS) * RATE_LIMIT_MAX_REQUESTS);
  if (tokensToAdd > 0) {
    record.tokens = Math.min(RATE_LIMIT_MAX_REQUESTS, record.tokens + tokensToAdd);
    record.lastRefill = now;
  }

  if (record.tokens <= 0) {
    const retryAfter = Math.ceil((RATE_LIMIT_WINDOW_MS - (now - record.lastRefill)) / 1000);
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({ error: 'Rate limit exceeded' });
  }

  record.tokens -= 1;
  next();
}

// ---------- Helper: Generate Cache Key ----------
function generateAnalyticsCacheKey(params: any): string {
  // Deterministic key based on sorted JSON representation
  // Formula: key = SHA256(JSON.stringify(sortedParams))
  // For simplicity we use JSON.stringify with sorted keys
  const sorted = Object.keys(params)
    .sort()
    .reduce((obj, key) => {
      obj[key] = params[key];
      return obj;
    }, {} as Record<string, any>);
  return JSON.stringify(sorted);
}

// ---------- Controllers ----------
const router: Router = express.Router();

// Apply auth and rate limiting to all routes
router.use(authenticateJwt);
router.use(rateLimiter);

/**
 * GET /analytics
 * Query parameters are forwarded to the analytics service.
 * Results are cached using an LRU cache.
 */
router.get('/analytics', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const queryParams = req.query;

    // Basic validation: ensure at least one param is provided
    if (Object.keys(queryParams).length === 0) {
      return res.status(400).json({ error: 'Missing query parameters for analytics' });
    }

    const cacheKey = generateAnalyticsCacheKey(queryParams);
    if (analyticsCache.has(cacheKey)) {
      return res.json({ source: 'cache', data: analyticsCache.get(cacheKey) });
    }

    // Call the analytics service
    const analyticsResult = await analyticsService.runAnalytics(queryParams);
    analyticsCache.set(cacheKey, analyticsResult);
    return res.json({ source: 'service', data: analyticsResult });
  } catch (err) {
    console.error('Analytics endpoint error:', err);
    return res.status(500).json({ error: 'Failed to process analytics request' });
  }
});

/**
 * POST /train
 * Body should contain training configuration.
 * Dispatches a training job to an async queue.
 */
router.post('/train', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { modelId, datasetId, hyperparameters } = req.body;

    // Input validation
    if (!modelId || typeof modelId !== 'string') {
      return res.status(400).json({ error: 'Invalid or missing modelId' });
    }
    if (!datasetId || typeof datasetId !== 'string') {
      return res.status(400).json({ error: 'Invalid or missing datasetId' });
    }
    if (hyperparameters && typeof hyperparameters !== 'object') {
      return res.status(400).json({ error: 'hyperparameters must be an object if provided' });
    }

    const jobData = {
      userId: req.userId,
      modelId,
      datasetId,
      hyperparameters: hyperparameters || {},
    };

    const job = await trainingQueue.add(jobData, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    });

    // Optionally, you could store job metadata via trainerService
    await trainerService.recordJobSubmission(job.id, jobData);

    return res.status(202).json({ jobId: job.id, status: 'queued' });
  } catch (err) {
    console.error('Training endpoint error:', err);
    return res.status(500).json({ error: 'Failed to queue training job' });
  }
});

/**
 * POST /explain
 * Body should contain data to be explained.
 */
router.post('/explain', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { modelId, input } = req.body;

    // Input validation
    if (!modelId || typeof modelId !== 'string') {
      return res.status(400).json({ error: 'Invalid or missing modelId' });
    }
    if (input === undefined) {
      return res.status(400).json({ error: 'Missing input for explanation' });
    }

    const explanation = await explainerService.explain({ modelId