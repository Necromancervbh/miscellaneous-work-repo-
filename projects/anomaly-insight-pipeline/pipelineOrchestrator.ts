import express, { Request, Response, NextFunction, Router } from 'express';
import { Queue, FlowProducer, Job, QueueOptions } from 'bullmq';
import { createClient } from 'redis';
import jwt, { JwtPayload } from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import LRUCache from 'lru-cache';
import { z } from 'zod';
import crypto from 'crypto';

// ---------- Configuration ----------
const {
  REDIS_URL = 'redis://localhost:6379',
  JWT_SECRET = 'your_jwt_secret',
  RATE_LIMIT_WINDOW_MS = '60000', // 1 minute
  RATE_LIMIT_MAX = '100', // max requests per window per IP
  CACHE_MAX_ITEMS = '500',
  CACHE_TTL_MS = '300000', // 5 minutes
} = process.env;

// ---------- Redis Connection ----------
const redisConnection = createClient({ url: REDIS_URL });
redisConnection.on('error', (err) => console.error('Redis Client Error', err));
redisConnection.connect().catch(console.error);

// ---------- BullMQ Queues ----------
const queueOptions: QueueOptions = {
  connection: redisConnection,
};

const detectionQueue = new Queue('detection', queueOptions);
const analyticsQueue = new Queue('analytics', queueOptions);
const recommendationQueue = new Queue('recommendation', queueOptions);
const flowProducer = new FlowProducer({ connection: redisConnection });

// ---------- LRU Cache ----------
type CacheValue = {
  result: any;
  timestamp: number;
};

const cache = new LRUCache<string, CacheValue>({
  max: Number(CACHE_MAX_ITEMS),
  ttl: Number(CACHE_TTL_MS),
});

// ---------- Input Validation ----------
const detectionInputSchema = z.object({
  // Example fields – adjust to actual domain requirements
  entityId: z.string().uuid(),
  payload: z.record(z.any()),
  timestamp: z
    .string()
    .refine((val) => !isNaN(Date.parse(val)), { message: 'Invalid ISO date string' })
    .optional(),
});

// ---------- Helper Functions ----------
function generateCacheKey(body: any): string {
  // Stable hash of the request body
  const json = JSON.stringify(body, Object.keys(body).sort());
  return crypto.createHash('sha256').update(json).digest('hex');
}

function verifyJwt(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as JwtPayload;
    return decoded;
  } catch (err) {
    return null;
  }
}

// ---------- Middleware ----------
function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header' });
  }
  const token = authHeader.slice(7);
  const payload = verifyJwt(token);
  if (!payload) {
    return res.status(401).json({ error: 'Invalid JWT token' });
  }
  // Attach payload to request for downstream use if needed
  (req as any).user = payload;
  next();
}

const apiRateLimiter = rateLimit({
  windowMs: Number(RATE_LIMIT_WINDOW_MS),
  max: Number(RATE_LIMIT_MAX),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_, res) => {
    res.status(429).json({ error: 'Too many requests, please try again later.' });
  },
});

// ---------- Router ----------
export function createPipelineOrchestrator(): Router {
  const router = express.Router();

  router.use(express.json());
  router.use(authMiddleware);
  router.use(apiRateLimiter);

  router.post('/pipeline', async (req: Request, res: Response) => {
    // Input validation
    const parseResult = detectionInputSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ error: 'Invalid input', details: parseResult.error.format() });
    }
    const input = parseResult.data;

    // Cache lookup
    const cacheKey = generateCacheKey(input);
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.status(200).json({
        source: 'cache',
        result: cached.result,
        cachedAt: new Date(cached.timestamp).toISOString(),
      });
    }

    // Enqueue pipeline using FlowProducer
    try {
      const flow = await flowProducer.add({
        name: 'detection',
        queueName: detectionQueue.name,
        data: input,
        children: [
          {
            name: 'analytics',
            queueName: analyticsQueue.name,
            data: {}, // analytics can fetch detection result via jobId or shared storage
            children: [
              {
                name: 'recommendation',
                queueName: recommendationQueue.name,
                data: {}, // recommendation can fetch analytics result similarly
              },
            ],
          },
        ],
      });

      // The root job is the detection job; its id can be used to trace the pipeline
      const rootJobId = flow.job.id;

      // Respond with job identifiers
      res.status(202).json({
        message: 'Pipeline accepted',
        pipelineId: rootJobId,
        jobs: {
          detection: flow.job.id,
          analytics: flow.children?.[0]?.job?.id ?? null,
          recommendation: flow.children?.[0]?.children?.[0]?.job?.id ?? null,
        },
      });
    } catch (err) {
      console.error('Error enqueuing pipeline:', err);
      res.status(500).json({ error: 'Failed to enqueue pipeline jobs' });
    }
  });

  // Endpoint to retrieve cached result (optional)
  router.get('/pipeline/result/:hash', (req: Request, res: Response) => {
    const { hash } = req.params;