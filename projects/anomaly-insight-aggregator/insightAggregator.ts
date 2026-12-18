import express, { Request, Response, NextFunction } from 'express';
import bodyParser from 'body-parser';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { DBSCAN } from 'ml-dbscan';
import { z, ZodError } from 'zod';
import dotenv from 'dotenv';
import helmet from 'helmet';
import morgan from 'morgan';

// Load environment variables
dotenv.config();

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret';
const RATE_LIMIT_WINDOW_MS = process.env.RATE_LIMIT_WINDOW_MS
  ? parseInt(process.env.RATE_LIMIT_WINDOW_MS)
  : 60 * 1000; // 1 minute
const RATE_LIMIT_MAX = process.env.RATE_LIMIT_MAX
  ? parseInt(process.env.RATE_LIMIT_MAX)
  : 100; // max requests per window

// -------------------- Types & Schemas --------------------
const AlertSchema = z.object({
  id: z.string().uuid(),
  timestamp: z.string().refine((s) => !isNaN(Date.parse(s)), {
    message: 'Invalid ISO timestamp',
  }),
  location: z.object({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
  }),
  severity: z.enum(['low', 'medium', 'high']),
  description: z.string().optional(),
});

const ForecastSchema = z.object({
  id: z.string().uuid(),
  timestamp: z.string().refine((s) => !isNaN(Date.parse(s)), {
    message: 'Invalid ISO timestamp',
  }),
  location: z.object({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
  }),
  predictedSeverity: z.enum(['low', 'medium', 'high']),
  confidence: z.number().min(0).max(1),
});

type Alert = z.infer<typeof AlertSchema>;
type Forecast = z.infer<typeof ForecastSchema>;

interface AnomalyVector {
  id: string;
  time: number; // epoch ms
  lat: number;
  lon: number;
  severityScore: number; // numeric representation of severity
}

// -------------------- In‑Memory Storage --------------------
const alerts: Alert[] = [];
const forecasts: Forecast[] = [];

// -------------------- Helper Functions --------------------
/**
 * Convert severity string to numeric score.
 * low = 1, medium = 2, high = 3
 */
function severityToScore(sev: 'low' | 'medium' | 'high'): number {
  const map: Record<string, number> = { low: 1, medium: 2, high: 3 };
  return map[sev];
}

/**
 * Build anomaly vectors from alerts and forecasts.
 * For forecasts we treat predictedSeverity as severityScore weighted by confidence.
 */
function buildAnomalyVectors(): AnomalyVector[] {
  const vectors: AnomalyVector[] = [];

  alerts.forEach((a) => {
    vectors.push({
      id: a.id,
      time: Date.parse(a.timestamp),
      lat: a.location.lat,
      lon: a.location.lon,
      severityScore: severityToScore(a.severity),
    });
  });

  forecasts.forEach((f) => {
    vectors.push({
      id: f.id,
      time: Date.parse(f.timestamp),
      lat: f.location.lat,
      lon: f.location.lon,
      severityScore:
        severityToScore(f.predictedSeverity) * Math.max(0, Math.min(1, f.confidence)),
    });
  });

  return vectors;
}

/**
 * Gaussian probability density function.
 * Formula: (1/(σ√(2π))) * exp(- (x-μ)² / (2σ²))
 */
function gaussianPdf(x: number, mu: number, sigma: number): number {
  if (sigma <= 0) return 0;
  const coeff = 1 / (sigma * Math.sqrt(2 * Math.PI));
  const exponent = -Math.pow(x - mu, 2) / (2 * sigma * sigma);
  return coeff * Math.exp(exponent);
}

/**
 * Compute Bayesian priority score for a vector given cluster statistics.
 * Prior P(priority) is assumed uniform across clusters.
 * Likelihood P(features|priority) is product of Gaussian PDFs per dimension.
 */
function computeBayesianScore(
  vector: AnomalyVector,
  clusterStats: {
    meanTime: number;
    stdTime: number;
    meanLat: number;
    stdLat: number;
    meanLon: number;
    stdLon: number;
    meanSeverity: number;
    stdSeverity: number;
  }
): number {
  const timeLikelihood = gaussianPdf(vector.time, clusterStats.meanTime, clusterStats.stdTime);
  const latLikelihood = gaussianPdf(vector.lat, clusterStats.meanLat, clusterStats.stdLat);
  const lonLikelihood = gaussianPdf(vector.lon, clusterStats.meanLon, clusterStats.stdLon);
  const sevLikelihood = gaussianPdf(
    vector.severityScore,
    clusterStats.meanSeverity,
    clusterStats.stdSeverity
  );

  // Assuming uniform prior, posterior ∝ product of likelihoods
  const posterior = timeLikelihood * latLikelihood * lonLikelihood * sevLikelihood;
  return posterior;
}

/**
 * Perform DBSCAN clustering on anomaly vectors.
 * Returns an array where each element is the cluster label for the corresponding vector.
 * Noise points are labeled -1.
 */
function runDBSCAN(vectors: AnomalyVector[]): number[] {
  // Feature matrix: [time, lat, lon, severityScore]
  const data = vectors.map((v) => [v.time, v.lat, v.lon, v.severityScore]);

  // DBSCAN parameters (tunable)
  const eps = 1.0e7; // distance threshold (adjusted for time in ms and spatial degrees)
  const minPts = 3;

  const dbscan = new DBSCAN();
  const clusters = dbscan.run(data, eps, minPts);
  // dbscan.run returns array of cluster arrays (indices). We need label per point.
  const labels = new Array(vectors.length).fill(-1);
  clusters.forEach((cluster, idx) => {
    cluster.forEach((pointIdx) => {
      labels[pointIdx] = idx;
    });
  });
  return labels;
}

/**
 * Aggregate insights: cluster vectors, compute Bayesian scores, and summarize.
 */
function aggregateInsights() {
  const vectors = buildAnomalyVectors();
  if (vectors.length === 0) {
    return { clusters: [], insights: [] };
  }

  const labels = runDBSCAN(vectors);
  const clusterMap = new Map<number, AnomalyVector[]>();

  vectors.forEach((vec, idx) => {
    const label = labels[idx];
    if (!clusterMap.has(label)) {
      clusterMap.set(label, []);
    }
    clusterMap.get(label)!.push(vec);
  });

  const insights = [];

  for (const [label, members] of clusterMap.entries()) {
    if (label === -1) continue; // skip noise

    // Compute statistics for the cluster
    const times = members.map((m) => m.time);
    const lats = members.map((m) => m.lat);
    const lons = members.map((m) => m.lon);
    const severities = members.map((m) => m.severityScore);

    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const std = (arr: number[], mu: number) => {
      const variance = arr.reduce((sum, val) => sum + Math.pow(val - mu