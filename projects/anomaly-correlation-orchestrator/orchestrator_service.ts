import express, { Request, Response, NextFunction } from 'express';
import { createServer } from 'http';
import { Server as WebSocketServer } from 'ws';
import jwt, { JwtPayload } from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import Redis from 'ioredis';
import LRUCache from 'lru-cache';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import bodyParser from 'body-parser';
import helmet from 'helmet';
import cors from 'cors';
import { URL } from 'url';

// ---------- Configuration ----------
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8080;
const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:5000/detect';
const ANALYTICS_QUEUE = 'analytics_queue';
const ALERTS_CHANNEL = 'alerts';
const CACHE_MAX_ITEMS = 1000;
const CACHE_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes

// ---------- Redis ----------
const redis = new Redis(REDIS_URL);
const redisSubscriber = new Redis(REDIS_URL);

// ---------- LRU Cache ----------
type CacheValue = {
  result: any;
  timestamp: number;
};
const cache = new LRUCache<string, CacheValue>({
  max: CACHE_MAX_ITEMS,
  ttl: CACHE_MAX_AGE_MS,
});

// ---------- Express App ----------
const app = express();
app.use(helmet());
app.use(cors());
app.use(bodyParser.json({ limit: '1mb' }));

// ---------- Rate Limiter ----------
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // limit each IP to 60 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({ error: 'Too many requests, please try again later.' });
  },
});
app.use('/api/', apiLimiter);

// ---------- JWT Middleware ----------
interface AuthenticatedRequest extends Request {
  user?: string | JwtPayload;
}
function authenticateJWT(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Authorization header missing' });
  }
  const token = authHeader.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: 'Bearer token missing' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid or expired token' });
  }
}

// ---------- Input Validation ----------
function validateAnalyticsPayload(payload: any): payload is { data: number[] } {
  if (typeof payload !== 'object' || payload === null) return false;
  if (!Array.isArray(payload.data)) return false;
  return payload.data.every((v) => typeof v === 'number');
}

// ---------- REST Endpoints ----------
app.post('/api/analytics', authenticateJWT, async (req: AuthenticatedRequest, res: Response) => {
  const payload = req.body;
  if (!validateAnalyticsPayload(payload)) {
    return res.status(400).json({ error: 'Invalid payload. Expected { data: number[] }' });
  }

  const jobId = uuidv4();
  const job = {
    id: jobId,
    data: payload.data,
    submittedAt: Date.now(),
    user: req.user,
  };

  try {
    // Enqueue job in Redis list
    await redis.rpush(ANALYTICS_QUEUE, JSON.stringify(job));
    res.status(202).json({ jobId });
  } catch (err) {
    console.error('Failed to enqueue job:', err);
    res.status(500).json({ error: 'Failed to enqueue job' });
  }
});

app.get('/api/result/:jobId', authenticateJWT, async (req: AuthenticatedRequest, res: Response) => {
  const { jobId } = req.params;
  if (!jobId) {
    return res.status(400).json({ error: 'Missing jobId parameter' });
  }

  const cached = cache.get(jobId);
  if (cached) {
    return res.status(200).json({ jobId, result: cached.result, cachedAt: cached.timestamp });
  }

  // Not ready yet
  return res.status(202).json({ jobId, status: 'Processing' });
});

// ---------- WebSocket Server ----------
const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: '/ws/alerts' });

wss.on('connection', (ws, req) => {
  // Simple auth via query param token (for demo purposes)
  const url = new URL(req.url ?? '', `http://${req.headers.host}`);
  const token = url.searchParams.get('token');
  if (!token) {
    ws.close(1008, 'Missing token');
    return;
  }
  try {
    jwt.verify(token, JWT_SECRET);
  } catch {
    ws.close(1008, 'Invalid token');
    return;
  }

  ws.send(JSON.stringify({ message: 'Connected to alerts stream' }));
});

redisSubscriber.subscribe(ALERTS_CHANNEL, (err, count) => {
  if (err) {
    console.error('Failed to subscribe to alerts channel:', err);
    return;
  }
  console.log(`Subscribed to ${ALERTS_CHANNEL} (${count} channels)`);
});

redisSubscriber.on('message', (channel, message) => {
  if (channel !== ALERTS_CHANNEL) return;
  let alert;
  try {
    alert = JSON.parse(message);
  } catch {
    console.warn('Received malformed alert message');
    return;
  }
  const payload = JSON.stringify({ type: 'alert', data: alert });
  wss.clients.forEach((client) => {
    if (client.readyState === client.OPEN) {
      client.send(payload);
    }
  });
});

// ---------- Background Worker ----------
async function processQueue() {
  while (true) {
    try {
      // BRPOP blocks until an element is available (timeout 5 seconds)
      const result = await redis.brpop(ANALYTICS_QUEUE, 5);
      if (!result) continue; // timeout, loop again

      const [, jobStr] = result;
      const job = JSON.parse(jobStr);
      const { id, data } = job;

      // Call Python micro‑service
      const response = await axios.post(
        PYTHON_SERVICE_URL,
        { data },
        { timeout: 10_000 }
      );

      const detectionResult = response.data;

      // Cache the result
      cache.set(id, { result: detectionResult, timestamp: Date.now() });

      // Publish alert if anomaly detected
      if (detectionResult.anomaly) {
        const alert = {
          jobId: id,
          timestamp: Date.now(),
          details: detectionResult,
        };
        await redis.publish(ALERTS_CHANNEL, JSON.stringify(alert));
      }
    } catch (err) {
      console.error('Error processing analytics job:', err);
      // Optional: implement retry/backoff logic here
    }
  }
}

// Start background worker (non‑blocking)
processQueue().catch((e) => console.error('Worker crashed:', e));

// ---------- Server Startup ----------
httpServer.listen(PORT, () => {
  console.log(`Orchestrator service listening on port ${PORT}`);
});

export { app, httpServer, wss, redis, redisSubscriber, cache, processQueue };