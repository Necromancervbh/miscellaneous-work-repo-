import express, { Request, Response, NextFunction, Router } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import PQueue from 'p-queue';
import { runAnalytics } from './analytics_service';

// ---------- Configuration ----------
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';
const RATE_LIMIT_POINTS = Number(process.env.RATE_LIMIT_POINTS) || 10; // tokens
const RATE_LIMIT_DURATION = Number(process.env.RATE_LIMIT_DURATION) || 60; // seconds
const QUEUE_CONCURRENCY = Number(process.env.QUEUE_CONCURRENCY) || 5;

// ---------- JWT Validation Middleware ----------
function validateJwt(req: Request, res: Response, next: NextFunction): void {
    const authHeader = req.headers['authorization'];
    if (!authHeader) {
        res.status(401).json({ error: 'Authorization header missing' });
        return;
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
        res.status(401).json({ error: 'Bearer token missing' });
        return;
    }

    jwt.verify(token, JWT_SECRET, (err, decoded) => {
        if (err) {
            res.status(401).json({ error: 'Invalid token' });
            return;
        }
        // Attach decoded payload to request for downstream use
        (req as any).user = decoded as JwtPayload;
        next();
    });
}

// ---------- Token‑Bucket Rate Limiter ----------
const rateLimiter = new RateLimiterMemory({
    points: RATE_LIMIT_POINTS, // Number of tokens
    duration: RATE_LIMIT_DURATION, // Per duration in seconds
    // token bucket algorithm: each request consumes 1 point
});

async function enforceRateLimit(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        // Use a key that identifies the client; here we use the JWT subject or IP as fallback
        const key = ((req as any).user?.sub as string) || req.ip;
        await rateLimiter.consume(key, 1);
        next();
    } catch (rlRejected) {
        res.set('Retry-After', String(Math.ceil(rateLimiter.duration)));
        res.status(429).json({ error: 'Too Many Requests' });
    }
}

// ---------- Async Worker Queue ----------
const analyticsQueue = new PQueue({ concurrency: QUEUE_CONCURRENCY });

// ---------- Helper: Stream JSON Array ----------
async function streamAnalyticsResults(
    res: Response,
    queryParams: { offset: number; limit: number }
): Promise<void> {
    // Set streaming headers
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Transfer-Encoding', 'chunked');

    // Begin JSON array
    res.write('[');
    let isFirst = true;

    try {
        // runAnalytics is assumed to return an AsyncIterable of result objects
        for await (const item of runAnalytics(queryParams)) {
            const chunk = (isFirst ? '' : ',') + JSON.stringify(item);
            res.write(chunk);
            isFirst = false;
        }
    } catch (err) {
        // If an error occurs during processing, abort the stream with an error object
        const errorChunk = (isFirst ? '' : ',') + JSON.stringify({ error: 'Analytics processing failed' });
        res.write(errorChunk);
        console.error('Analytics processing error:', err);
    } finally {
        // End JSON array and finish response
        res.write(']');
        res.end();
    }
}

// ---------- /analytics GET Handler ----------
async function analyticsHandler(req: Request, res: Response): Promise<void> {
    // Validate pagination parameters
    const page = parseInt(req.query.page as string, 10) || 1;
    const limit = parseInt(req.query.limit as string, 10) || 100;

    if (page < 1 || limit < 1) {
        res.status(400).json({ error: 'Invalid pagination parameters' });
        return;
    }

    const offset = (page - 1) * limit;

    // Enqueue the streaming task
    try {
        await analyticsQueue.add(() => streamAnalyticsResults(res, { offset, limit }));
    } catch (queueErr) {
        console.error('Queue processing error:', queueErr);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Internal server error' });
        }
    }
}

// ---------- Router Export ----------
const router: Router = express.Router();

router.get(
    '/analytics',
    validateJwt,
    enforceRateLimit,
    analyticsHandler
);

export default router;