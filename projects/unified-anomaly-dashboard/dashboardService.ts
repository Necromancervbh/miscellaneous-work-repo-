import WebSocket, { Server as WebSocketServer, Data as WSData } from 'ws';
import EventEmitter from 'events';
import jwt from 'jsonwebtoken';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import PCA from 'ml-pca';
import DBSCAN from 'ml-dbscan';
import { URL } from 'url';
import http from 'http';
import https from 'https';
import { IncomingMessage } from 'http';

/**
 * Interface representing a single anomaly detection event.
 */
export interface AnomalyEvent {
    /** Unique identifier of the event */
    id: string;
    /** Unix epoch timestamp in milliseconds */
    timestamp: number;
    /** Feature vector of the event */
    features: number[];
    /** Optional additional payload */
    [key: string]: any;
}

/**
 * Interface representing a clustered result after PCA and DBSCAN.
 */
export interface ClusteredResult {
    /** Timestamp when the clustering was performed */
    generatedAt: number;
    /** Reduced dimensionality data points */
    points: number[][];
    /** Cluster assignment for each point (-1 for noise) */
    labels: number[];
    /** Explained variance ratio for each principal component */
    varianceExplained: number[];
}

/**
 * Configuration options for the DashboardService.
 */
export interface DashboardServiceOptions {
    /** URL of the real‑time anomaly detection WebSocket endpoint */
    sourceEndpoint: string;
    /** JWT secret or public key used to verify client tokens */
    jwtSecret: string | Buffer;
    /** Maximum number of events to keep in the buffer */
    bufferSize?: number;
    /** Interval (ms) between clustering runs */
    clusteringIntervalMs?: number;
    /** Number of principal components to retain */
    pcaComponents?: number;
    /** DBSCAN epsilon (neighborhood radius) */
    dbscanEpsilon?: number;
    /** DBSCAN minimum points to form a cluster */
    dbscanMinPts?: number;
    /** Rate limit: max messages per second per client */
    maxMessagesPerSec?: number;
    /** Port for the WebSocket server */
    wsPort?: number;
}

/**
 * DashboardService subscribes to a real‑time anomaly detection endpoint,
 * buffers events, applies PCA and DBSCAN clustering, and emits results
 * through a JWT‑protected, rate‑limited multiplexed WebSocket channel.
 */
export class DashboardService extends EventEmitter {
    private sourceWs: WebSocket | null = null;
    private readonly options: Required<DashboardServiceOptions>;
    private readonly buffer: AnomalyEvent[] = [];
    private readonly wss: WebSocketServer;
    private readonly clientRateLimiters: Map<WebSocket, RateLimiterMemory> = new Map();

    constructor(options: DashboardServiceOptions) {
        super();

        // Apply defaults
        this.options = {
            bufferSize: 1000,
            clusteringIntervalMs: 5000,
            pcaComponents: 2,
            dbscanEpsilon: 0.5,
            dbscanMinPts: 5,
            maxMessagesPerSec: 5,
            wsPort: 8080,
            ...options,
        };

        // Validate options
        this.validateOptions();

        // Initialise WebSocket server for clients
        this.wss = new WebSocketServer({ port: this.options.wsPort });
        this.wss.on('connection', this.handleClientConnection.bind(this));

        // Start subscription to source endpoint
        this.connectToSource();

        // Periodic clustering
        setInterval(this.performClustering.bind(this), this.options.clusteringIntervalMs);
    }

    /**
     * Validate configuration options.
     * Throws an Error if any option is invalid.
     */
    private validateOptions(): void {
        try {
            new URL(this.options.sourceEndpoint);
        } catch {
            throw new Error('Invalid sourceEndpoint URL');
        }

        if (typeof this.options.jwtSecret !== 'string' && !Buffer.isBuffer(this.options.jwtSecret)) {
            throw new Error('jwtSecret must be a string or Buffer');
        }

        if (this.options.bufferSize <= 0) throw new Error('bufferSize must be > 0');
        if (this.options.clusteringIntervalMs <= 0) throw new Error('clusteringIntervalMs must be > 0');
        if (this.options.pcaComponents <= 0) throw new Error('pcaComponents must be > 0');
        if (this.options.dbscanEpsilon <= 0) throw new Error('dbscanEpsilon must be > 0');
        if (this.options.dbscanMinPts <= 0) throw new Error('dbscanMinPts must be > 0');
        if (this.options.maxMessagesPerSec <= 0) throw new Error('maxMessagesPerSec must be > 0');
        if (this.options.wsPort <= 0 || this.options.wsPort > 65535) throw new Error('wsPort must be a valid TCP port');
    }

    /**
     * Establishes a WebSocket connection to the source anomaly detection endpoint.
     * Handles reconnection with exponential backoff.
     */
    private connectToSource(attempt: number = 0): void {
        const maxBackoff = 30000; // 30 seconds
        const backoff = Math.min(1000 * 2 ** attempt, maxBackoff);

        try {
            this.sourceWs = new WebSocket(this.options.sourceEndpoint);
        } catch (err) {
            console.error('Failed to create source WebSocket:', err);
            setTimeout(() => this.connectToSource(attempt + 1), backoff);
            return;
        }

        this.sourceWs.on('open', () => {
            console.info('Connected to anomaly source endpoint');
        });

        this.sourceWs.on('message', (data: WSData) => {
            this.handleSourceMessage(data);
        });

        this.sourceWs.on('close', (code: number, reason: Buffer) => {
            console.warn(`Source connection closed (code=${code}, reason=${reason.toString()})`);
            this.sourceWs = null;
            setTimeout(() => this.connectToSource(attempt + 1), backoff);
        });

        this.sourceWs.on('error', (err: Error) => {
            console.error('Source WebSocket error:', err);
            // Connection will be closed and trigger reconnection via 'close' event
        });
    }

    /**
     * Handles incoming messages from the source endpoint.
     * Expects JSON string representing an AnomalyEvent.
     */
    private handleSourceMessage(data: WSData): void {
        let parsed: unknown;
        try {
            parsed = JSON.parse(data.toString());
        } catch (err) {
            console.error('Failed to parse source message as JSON:', err);
            return;
        }

        if (!this.isValidAnomalyEvent(parsed)) {
            console.warn('Received malformed anomaly event:', parsed);
            return;
        }

        const event = parsed as AnomalyEvent;
        this.bufferEvent(event);
    }

    /**
     * Type guard to validate AnomalyEvent shape.
     */
    private isValidAnomalyEvent(obj: unknown): obj is AnomalyEvent {
        if (typeof obj !== 'object' || obj === null) return false;
        const ev = obj as Partial<AnomalyEvent>;
        return (
            typeof ev.id === 'string' &&
            typeof ev.timestamp === '