import express, { Request, Response, NextFunction, Router } from 'express';
import { Server as WebSocketServer, client as WebSocketClient } from 'ws';
import LRUCache from 'lru-cache';
import jwt from 'jsonwebtoken';
import bodyParser from 'body-parser';
import crypto from 'crypto';
import { URL } from 'url';

/**
 * Types
 */
interface Alert {
  id: string;
  timestamp: number; // epoch ms
  source: string;
  severity: 'low' | 'medium' | 'high';
  payload: Record<string, any>;
}

interface ScoredAlert extends Alert {
  pcaScore: number;
  bayesianScore: number;
}

/**
 * Configuration interface
 */
interface OrchestratorConfig {
  websocketUrl: string;
  jwtSecret: string;
  cacheMaxSize: number; // max number of alerts to keep
  port: number;
}

/**
 * Utility functions
 */
function isValidAlert(obj: any): obj is Alert {
  if (typeof obj !== 'object' || obj === null) return false;
  if (typeof obj.id !== 'string') return false;
  if (typeof obj.timestamp !== 'number') return false;
  if (typeof obj.source !== 'string') return false;
  if (!['low', 'medium', 'high'].includes(obj.severity)) return false;
  if (typeof obj.payload !== 'object' || obj.payload === null) return false;
  return true;
}

/**
 * JWT authentication middleware
 */
function jwtAuthMiddleware(secret: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    if (!authHeader) {
      return res.status(401).json({ error: 'Missing Authorization header' });
    }
    const token = authHeader.split(' ')[1];
    if (!token) {
      return res.status(401).json({ error: 'Malformed Authorization header' });
    }
    jwt.verify(token, secret, (err, decoded) => {
      if (err) {
        return res.status(403).json({ error: 'Invalid token' });
      }
      // Attach decoded payload to request for downstream use if needed
      (req as any).user = decoded;
      next();
    });
  };
}

/**
 * Scoring functions
 * PCA and Bayesian scoring are placeholder implementations.
 * In a real system they would invoke ML models or external services.
 */

/**
 * PCA scoring (placeholder)
 * Formula (simplified): score = Σ (feature_i * weight_i) / Σ weight_i
 */
async function computePcaScore(alert: Alert): Promise<number> {
  // Simulate async computation
  await new Promise((resolve) => setTimeout(resolve, 10));
  const features = Object.values(alert.payload).filter((v) => typeof v === 'number') as number[];
  if (features.length === 0) return 0;
  const weights = features.map(() => 1); // equal weighting
  const numerator = features.reduce((sum, f, i) => sum + f * weights[i], 0);
  const denominator = weights.reduce((sum, w) => sum + w, 0);
  return numerator / denominator;
}

/**
 * Bayesian scoring (placeholder)
 * Formula (simplified): score = (prior * likelihood) / evidence
 */
async function computeBayesianScore(alert: Alert): Promise<number> {
  await new Promise((resolve) => setTimeout(resolve, 10));
  const prior = 0.5; // assume uniform prior
  const likelihood = Math.min(1, Math.max(0, (alert.payload?.value ?? 0) / 100));
  const evidence = 1; // normalizing constant
  return (prior * likelihood) / evidence;
}

/**
 * Orchestrator Service
 */
export class OrchestratorService {
  private config: OrchestratorConfig;
  private wsClient: WebSocketClient | null = null;
  private alertCache: LRUCache<string, ScoredAlert>;
  private router: Router;

  constructor(config: OrchestratorConfig) {
    this.config = config;

    // LRU cache stores up to config.cacheMaxSize alerts, evicting least-recently-used
    this.alertCache = new LRUCache<string, ScoredAlert>({
      max: config.cacheMaxSize,
    });

    this.router = express.Router();
    this.setupMiddleware();
    this.setupRoutes();
    this.connectWebSocket();
  }

  /**
   * Expose the Express router for mounting in an application
   */
  public getRouter(): Router {
    return this.router;
  }

  /**
   * Initialize Express middle‑ware (JSON body parsing + JWT auth)
   */
  private setupMiddleware() {
    this.router.use(bodyParser.json());
    this.router.use(jwtAuthMiddleware(this.config.jwtSecret));
  }

  /**
   * Define REST endpoints
   */
  private setupRoutes() {
    /**
     * GET /summary
     * Query parameters:
     *   - severity (optional) filter by severity
     *   - source (optional) filter by source
     * Returns aggregated statistics:
     *   - totalCount
     *   - severityCounts
     *   - averagePcaScore
     *   - averageBayesianScore
     */
    this.router.get('/summary', async (req: Request, res: Response) => {
      try {
        const severityFilter = req.query.severity as string | undefined;
        const sourceFilter = req.query.source as string | undefined;

        const alerts = Array.from(this.alertCache.values()).filter((a) => {
          if (severityFilter && a.severity !== severityFilter) return false;
          if (sourceFilter && a.source !== sourceFilter) return false;
          return true;
        });

        const totalCount = alerts.length;
        const severityCounts = alerts.reduce<Record<string, number>>((acc, a) => {
          acc[a.severity] = (acc[a.severity] ?? 0) + 1;
          return acc;
        }, {});

        const avgPcaScore =
          totalCount > 0
            ? alerts.reduce((sum, a) => sum + a.pcaScore, 0) / totalCount
            : 0;
        const avgBayesianScore =
          totalCount > 0
            ? alerts.reduce((sum, a) => sum + a.bayesianScore, 0) / totalCount
            : 0;

        res.json({
          totalCount,
          severityCounts,
          averagePcaScore: avgPcaScore,
          averageBayesianScore: avgBayesianScore,
        });
      } catch (err) {
        console.error('Error handling /summary:', err);
        res.status(500).json({ error: 'Internal server error' });
      }
    });
  }

  /**
   * Connect to the alert WebSocket and set up listeners
   */
  private connectWebSocket() {
    try {
      const url = new URL(this.config.websocketUrl);
      this.wsClient = new WebSocketClient(url.toString());

      this.wsClient.on('open', () => {
        console.info('WebSocket connection opened to', this.config.websocketUrl);
      });

      this.wsClient.on('message', (data: WebSocketServer.Data) => {
        this.handleWebSocketMessage(data);
      });

      this.wsClient.on('error', (err) => {
        console.error('WebSocket error:', err);
      });

      this.wsClient.on('close', (code, reason) => {
        console.warn(`WebSocket closed (code=${code}, reason=${reason.toString()}). Reconnecting in 5s...`);
        setTimeout(() => this.connectWebSocket(), 5000);
      });
    } catch (err) {
      console.error('Failed to initialize WebSocket client:', err);
    }
  }

  /**
   * Process incoming WebSocket messages