import express, { Request, Response, NextFunction } from 'express';
import { createServer as createHttpServer } from 'http';
import { Server as WebSocketServer, WebSocket } from 'ws';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import Redis from 'ioredis';
import bodyParser from 'body-parser';
import cors from 'cors';
import dotenv from 'dotenv';
import { v4 as uuidv4 } from 'uuid';

// Load environment variables
dotenv.config();

const {
    PORT = '3000',
    JWT_SECRET = 'change_this_secret',
    REDIS_URL = 'redis://localhost:6379',
    WS_URL = '',
    RATE_LIMIT_WINDOW_MS = '60000',
    RATE_LIMIT_MAX = '100',
} = process.env;

// ---------- Kalman Filter Implementation ----------
/**
 * Simple 1D Kalman Filter.
 * Equations:
 *   Predict:
 *     x̂ₖ|ₖ₋₁ = A * x̂ₖ₋₁|ₖ₋₁ + B * uₖ
 *     Pₖ|ₖ₋₁ = A * Pₖ₋₁|ₖ₋₁ * Aᵀ + Q
 *   Update:
 *     Kₖ = Pₖ|ₖ₋₁ * Hᵀ * (H * Pₖ|ₖ₋₁ * Hᵀ + R)⁻¹
 *     x̂ₖ|ₖ = x̂ₖ|ₖ₋₁ + Kₖ * (zₖ - H * x̂ₖ|ₖ₋₁)
 *     Pₖ|ₖ = (I - Kₖ * H) * Pₖ|ₖ₋₁
 */
class KalmanFilter {
    private A: number; // State transition
    private B: number; // Control input model
    private H: number; // Observation model
    private Q: number; // Process noise covariance
    private R: number; // Measurement noise covariance
    private x: number; // Estimated state
    private P: number; // Estimated covariance

    constructor({
        A = 1,
        B = 0,
        H = 1,
        Q = 1e-5,
        R = 0.01,
        initialState = 0,
        initialCovariance = 1,
    }: {
        A?: number;
        B?: number;
        H?: number;
        Q?: number;
        R?: number;
        initialState?: number;
        initialCovariance?: number;
    } = {}) {
        this.A = A;
        this.B = B;
        this.H = H;
        this.Q = Q;
        this.R = R;
        this.x = initialState;
        this.P = initialCovariance;
    }

    predict(u = 0): number {
        // Predict the state
        this.x = this.A * this.x + this.B * u;
        // Predict the error covariance
        this.P = this.A * this.P * this.A + this.Q;
        return this.x;
    }

    update(z: number): number {
        // Compute Kalman Gain
        const K = (this.P * this.H) / (this.H * this.P * this.H + this.R);
        // Update estimate with measurement z
        this.x = this.x + K * (z - this.H * this.x);
        // Update error covariance
        this.P = (1 - K * this.H) * this.P;
        return this.x;
    }

    filter(z: number, u = 0): number {
        this.predict(u);
        return this.update(z);
    }

    getState(): number {
        return this.x;
    }
}

// ---------- DBSCAN Clustering ----------
interface DBSCANPoint {
    id: string;
    coordinates: number[];
    [key: string]: any;
}

/**
 * Simple DBSCAN implementation for 2D points.
 * Uses Euclidean distance.
 */
function dbscan(
    points: DBSCANPoint[],
    eps: number,
    minPts: number
): Map<string, number> {
    const visited = new Set<string>();
    const clusters = new Map<string, number>();
    let clusterId = 0;

    const distance = (a: number[], b: number[]) => {
        let sum = 0;
        for (let i = 0; i < a.length; i++) {
            const d = a[i] - b[i];
            sum += d * d;
        }
        return Math.sqrt(sum);
    };

    const regionQuery = (point: DBSCANPoint) => {
        const neighbors: DBSCANPoint[] = [];
        for (const other of points) {
            if (distance(point.coordinates, other.coordinates) <= eps) {
                neighbors.push(other);
            }
        }
        return neighbors;
    };

    const expandCluster = (point: DBSCANPoint, neighbors: DBSCANPoint[]) => {
        clusters.set(point.id, clusterId);
        const seeds = [...neighbors];
        while (seeds.length) {
            const current = seeds.shift()!;
            if (!visited.has(current.id)) {
                visited.add(current.id);
                const currentNeighbors = regionQuery(current);
                if (currentNeighbors.length >= minPts) {
                    seeds.push(...currentNeighbors);
                }
            }
            if (!clusters.has(current.id)) {
                clusters.set(current.id, clusterId);
            }
        }
    };

    for (const point of points) {
        if (visited.has(point.id)) continue;
        visited.add(point.id);
        const neighbors = regionQuery(point);
        if (neighbors.length < minPts) {
            // Noise point, we do not store it in any cluster
            continue;
        }
        expandCluster(point, neighbors);
        clusterId++;
    }

    return clusters; // Map of point.id -> clusterId
}

// ---------- Redis Cache ----------
const redis = new Redis(REDIS_URL);

// Helper to store aggregated result with LRU eviction (Redis handles LRU via maxmemory-policy)
// We store JSON stringified data under a key pattern "agg:{timestamp}"
async function cacheAggregatedResult(timestamp: number, data: any): Promise<void> {
    const key = `agg:${timestamp}`;
    await redis.set(key, JSON.stringify(data));
    // Set a TTL of 24 hours to bound memory usage
    await redis.expire(key, 60 * 60 * 24);
}

// Retrieve recent results (last N minutes)
async function getRecentAggregatedResults(
    sinceTimestamp: number
): Promise<any[]> {
    const keys = await redis.keys('agg:*');
    const results: any[] = [];
    for (const key of keys) {
        const ts = parseInt(key.split(':')[1], 10);
        if (ts >= sinceTimestamp) {
            const raw = await redis.get(key);
            if (raw) {
                results.push(JSON.parse(raw));
            }
        }
    }
    // Sort by timestamp ascending
    results.sort