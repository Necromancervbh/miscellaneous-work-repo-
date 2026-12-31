import { Readable, Transform } from 'stream';
import { EventEmitter } from 'events';
import fetch, { Response } from 'node-fetch';

/**
 * Simple asynchronous queue implementation.
 * Items are processed in FIFO order using the provided worker function.
 */
class AsyncQueue<T> {
    private queue: T[] = [];
    private processing = false;
    private readonly worker: (item: T) => Promise<void>;

    constructor(worker: (item: T) => Promise<void>) {
        if (typeof worker !== 'function') {
            throw new TypeError('Worker must be a function');
        }
        this.worker = worker;
    }

    enqueue(item: T): void {
        this.queue.push(item);
        this.processNext();
    }

    private async processNext(): Promise<void> {
        if (this.processing || this.queue.length === 0) {
            return;
        }
        this.processing = true;
        const item = this.queue.shift() as T;
        try {
            await this.worker(item);
        } catch (err) {
            // Emit error but continue processing remaining items
            this.emit('error', err);
        } finally {
            this.processing = false;
            // Continue with next item
            this.processNext();
        }
    }

    // Simple EventEmitter pattern for error propagation
    private emitter = new EventEmitter();

    on(event: 'error', listener: (err: unknown) => void): this {
        this.emitter.on(event, listener);
        return this;
    }

    private emit(event: 'error', ...args: unknown[]): void {
        this.emitter.emit(event, ...args);
    }
}

/**
 * Kalman filter for 1‑dimensional data.
 * Equations:
 *   Predict:   x̂ₖ|ₖ₋₁ = A * x̂ₖ₋₁|ₖ₋₁ + B * uₖ
 *              Pₖ|ₖ₋₁ = A * Pₖ₋₁|ₖ₋₁ * Aᵀ + Q
 *   Update:    Kₖ = Pₖ|ₖ₋₁ * Hᵀ * (H * Pₖ|ₖ₋₁ * Hᵀ + R)⁻¹
 *              x̂ₖ|ₖ = x̂ₖ|ₖ₋₁ + Kₖ * (zₖ - H * x̂ₖ|ₖ₋₁)
 *              Pₖ|ₖ = (I - Kₖ * H) * Pₖ|ₖ₋₁
 */
class KalmanFilter1D {
    private A: number; // State transition coefficient
    private B: number; // Control input coefficient
    private H: number; // Observation model coefficient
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

    /**
     * Process a new measurement.
     * @param measurement Observed value (zₖ)
     * @param control Optional control input (uₖ)
     * @returns Filtered estimate (x̂ₖ|ₖ)
     */
    step(measurement: number, control: number = 0): number {
        if (typeof measurement !== 'number' || typeof control !== 'number') {
            throw new TypeError('Measurement and control must be numbers');
        }

        // Predict
        const xPred = this.A * this.x + this.B * control;
        const PPred = this.A * this.P * this.A + this.Q;

        // Update
        const S = this.H * PPred * this.H + this.R; // Innovation covariance
        const K = (PPred * this.H) / S; // Kalman gain

        this.x = xPred + K * (measurement - this.H * xPred);
        this.P = (1 - K * this.H) * PPred;

        return this.x;
    }
}

/**
 * Simple K‑Means clustering for n‑dimensional vectors.
 * Uses Lloyd's algorithm with a fixed number of iterations.
 */
class KMeans {
    private readonly k: number;
    private readonly maxIter: number;
    private centroids: number[][] = [];

    constructor(k: number, maxIter: number = 100) {
        if (!Number.isInteger(k) || k <= 0) {
            throw new RangeError('k must be a positive integer');
        }
        if (!Number.isInteger(maxIter) || maxIter <= 0) {
            throw new RangeError('maxIter must be a positive integer');
        }
        this.k = k;
        this.maxIter = maxIter;
    }

    /**
     * Fit the model to the provided data.
     * @param data Array of points, each point is an array of numbers.
     */
    fit(data: number[][]): void {
        if (!Array.isArray(data) || data.length === 0) {
            throw new Error('Data must be a non‑empty array');
        }
        const dim = data[0].length;
        if (!data.every(p => Array.isArray(p) && p.length === dim)) {
            throw new Error('All data points must have the same dimensionality');
        }

        // Initialize centroids by random sampling without replacement
        const shuffled = data.slice().sort(() => Math.random() - 0.5);
        this.centroids = shuffled.slice(0, this.k).map(p => p.slice());

        for (let iter = 0; iter < this.maxIter; iter++) {
            const clusters: number[][][] = Array.from({ length: this.k }, () => []);

            // Assignment step
            for (const point of data) {
                const idx = this.closestCentroid(point);
                clusters[idx].push(point);
            }

            // Update step
            let changed = false;
            for (let i = 0; i < this.k; i++) {
                if (clusters[i].length === 0) continue; // Empty cluster stays unchanged
                const newCentroid = this.meanPoint(clusters[i]);
                if (!this.pointsEqual(this.centroids[i], newCentroid)) {
                    changed = true;
                    this.centroids[i] = newCentroid;
                }
            }

            if (!changed) break; // Converged
        }
    }

    /**
     * Predict the nearest cluster index for a given point.
     * @param point Input vector.
     * @returns Index of the closest centroid.
     */
    predict(point: number[]): number {
        if (!Array.isArray(point) || point.length === 0) {
            throw new Error('Point must be a non‑empty array');
        }
        return this.closestCentroid(point);
    }

    /**
     * Return the current centroids.
     */
    getCentroids(): number[][] {
        return this.centroids.map(c => c.slice());
    }

    private closestCentroid(point: number[]): number {
        let minDist = Infinity;
        let minIdx = -1;
        for (let i = 0; i < this.centroids.length; i++) {
            const dist = this.euclideanDistance(point, this.centroids[i]);
            if (dist < minDist) {
                minDist = dist;
                minIdx = i;
            }
        }
        return minIdx;
    }

    private euclideanDistance(a: number[], b: number[]): number {
        let sum = 0;
        for (let