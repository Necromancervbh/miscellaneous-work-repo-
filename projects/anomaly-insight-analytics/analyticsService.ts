import express, { Request, Response, NextFunction } from 'express';
import bodyParser from 'body-parser';
import { spawn } from 'child_process';
import crypto from 'crypto';
import LRUCache from 'lru-cache';
import { URLSearchParams } from 'url';

// Types
interface AnomalyRecord {
    id: string;
    features: number[];
}

interface PCAResult {
    reduced: number[]; // reduced dimensional vector
}

interface BayesianPosterior {
    alpha: number;
    beta: number;
    mean: number; // posterior mean
}

interface Summary {
    id: string;
    pca: PCAResult;
    posterior: BayesianPosterior;
}

// Configuration
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;
const PCA_PYTHON_SCRIPT = process.env.PCA_PYTHON_SCRIPT || 'pca.py'; // expects a script that reads JSON from stdin and writes JSON to stdout
const PCA_OUTPUT_DIM = process.env.PCA_OUTPUT_DIM ? parseInt(process.env.PCA_OUTPUT_DIM) : 3;
const CACHE_MAX_ITEMS = process.env.CACHE_MAX_ITEMS ? parseInt(process.env.CACHE_MAX_ITEMS) : 1000;
const CACHE_MAX_AGE_MS = process.env.CACHE_MAX_AGE_MS ? parseInt(process.env.CACHE_MAX_AGE_MS) : 5 * 60 * 1000; // 5 minutes

// LRU Cache for summaries
const summaryCache = new LRUCache<string, Summary>({
    max: CACHE_MAX_ITEMS,
    ttl: CACHE_MAX_AGE_MS,
    allowStale: false,
});

// Utility Functions
function validateAnomalyRecord(record: any): record is AnomalyRecord {
    if (typeof record !== 'object' || record === null) return false;
    if (typeof record.id !== 'string' || record.id.trim() === '') return false;
    if (!Array.isArray(record.features) || record.features.length === 0) return false;
    if (!record.features.every((v: any) => typeof v === 'number' && !isNaN(v))) return false;
    return true;
}

/**
 * Compute a SHA256 hash of the input data to use as a cache key.
 * @param id Unique identifier of the record.
 * @param features Feature vector.
 */
function computeCacheKey(id: string, features: number[]): string {
    const hash = crypto.createHash('sha256');
    hash.update(id);
    hash.update(JSON.stringify(features));
    return hash.digest('hex');
}

/**
 * Calls a Python script to perform PCA on a batch of feature vectors.
 * The Python script must accept a JSON array of arrays via stdin and output a JSON array of reduced vectors.
 * @param data Matrix of shape (n_samples, n_features)
 */
function computePCA(data: number[][]): Promise<number[][]> {
    return new Promise((resolve, reject) => {
        const py = spawn('python', [PCA_PYTHON_SCRIPT, PCA_OUTPUT_DIM.toString()], {
            stdio: ['pipe', 'pipe', 'pipe'],
        });

        let stdout = '';
        let stderr = '';

        py.stdout.on('data', (chunk) => (stdout += chunk));
        py.stderr.on('data', (chunk) => (stderr += chunk));

        py.on('error', (err) => reject(new Error(`Failed to start Python process: ${err.message}`)));

        py.on('close', (code) => {
            if (code !== 0) {
                return reject(new Error(`Python process exited with code ${code}: ${stderr}`));
            }
            try {
                const result = JSON.parse(stdout);
                if (!Array.isArray(result) || !result.every((row) => Array.isArray(row))) {
                    throw new Error('Invalid PCA output format');
                }
                resolve(result);
            } catch (e) {
                reject(new Error(`Failed to parse PCA output: ${(e as Error).message}`));
            }
        });

        // Send input
        py.stdin.write(JSON.stringify(data));
        py.stdin.end();
    });
}

/**
 * Computes Bayesian posterior parameters assuming a Beta prior.
 * Formula:
 *   posterior_alpha = prior_alpha + successes
 *   posterior_beta  = prior_beta  + failures
 *   posterior_mean  = posterior_alpha / (posterior_alpha + posterior_beta)
 * @param priorAlpha Prior alpha (successes)
 * @param priorBeta  Prior beta (failures)
 * @param successes  Observed successes (e.g., anomaly count)
 * @param failures   Observed failures (e.g., normal count)
 */
function computeBayesianPosterior(
    priorAlpha: number,
    priorBeta: number,
    successes: number,
    failures: number
): BayesianPosterior {
    const alpha = priorAlpha + successes;
    const beta = priorBeta + failures;
    const mean = alpha / (alpha + beta);
    return { alpha, beta, mean };
}

// Service Class
class AnalyticsService {
    private app = express();

    constructor() {
        this.configureMiddleware();
        this.configureRoutes();
        this.handleErrors();
    }

    private configureMiddleware() {
        this.app.use(bodyParser.json({ limit: '1mb' }));
    }

    private configureRoutes() {
        this.app.post('/anomalies', this.handleAnomalyIngestion.bind(this));
        this.app.get('/summary', this.handleSummaryQuery.bind(this));
    }

    private async handleAnomalyIngestion(req: Request, res: Response, next: NextFunction) {
        try {
            const records: any = req.body;
            if (!Array.isArray(records) || records.length === 0) {
                return res.status(400).json({ error: 'Request body must be a non‑empty array of anomaly records.' });
            }

            // Validate all records
            const validRecords: AnomalyRecord[] = [];
            for (const rec of records) {
                if (!validateAnomalyRecord(rec)) {
                    return res.status(400).json({ error: `Invalid record format: ${JSON.stringify(rec)}` });
                }
                validRecords.push(rec);
            }

            // Prepare data for PCA
            const featureMatrix = validRecords.map((r) => r.features);
            const pcaReduced = await computePCA(featureMatrix); // returns array of reduced vectors

            // Compute Bayesian posterior for each record
            const priorAlpha = 1; // non‑informative prior
            const priorBeta = 1;
            const summaries: Summary[] = [];

            for (let i = 0; i < validRecords.length; i++) {
                const rec = validRecords[i];
                const reduced = pcaReduced[i];
                const posterior = computeBayesianPosterior(priorAlpha, priorBeta, 1, 0); // assuming each record is a single "success"

                const summary: Summary = {
                    id: rec.id,
                    pca: { reduced },
                    posterior,
                };

                const cacheKey = computeCacheKey(rec.id, rec.features);
                summaryCache.set(cacheKey, summary);
                summaries.push(summary);
            }

            res.status(202).json({ message: 'Anomaly data accepted for processing.', processed: summaries.length });
        } catch (err) {
            next(err);
        }
    }

    private handleSummaryQuery(req: Request, res: Response, next: NextFunction) {
        try {
            const idsParam = req.query.ids;
            if (typeof idsParam !== 'string' || idsParam.trim() === '') {
                return res.status(400).json({ error: 'Query parameter "ids"