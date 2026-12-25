import * as http from 'http';
import * as url from 'url';
import * as crypto from 'crypto';
import WebSocket, { Server as WebSocketServer } from 'ws';
import jwt from 'jsonwebtoken';
import LRU from 'lru-cache';

/**
 * Types and Interfaces
 */
interface AnomalyScore {
  /** Unique identifier for the anomaly */
  id: string;
  /** Numeric score indicating severity */
  score: number;
  /** Unix timestamp (ms) when the anomaly was detected */
  timestamp: number;
}

interface ActionNode {
  /** Unique identifier for the action */
  id: string;
  /** Human‑readable description */
  description: string;
}

interface Edge {
  /** Source node identifier */
  from: string;
  /** Destination node identifier */
  to: string;
  /** Optional weight (unused for BFS) */
  weight?: number;
}

/**
 * Directed Action Graph
 *
 * Stores nodes and adjacency list for BFS traversal.
 */
class ActionGraph {
  private nodes: Map<string, ActionNode> = new Map();
  private adjacency: Map<string, Set<string>> = new Map();

  /**
   * Adds a node to the graph.
   * @param node ActionNode to add.
   */
  addNode(node: ActionNode): void {
    if (!node?.id) {
      throw new Error('ActionNode must have a valid id.');
    }
    this.nodes.set(node.id, node);
    if (!this.adjacency.has(node.id)) {
      this.adjacency.set(node.id, new Set());
    }
  }

  /**
   * Adds a directed edge to the graph.
   * @param edge Edge definition.
   */
  addEdge(edge: Edge): void {
    if (!edge?.from || !edge?.to) {
      throw new Error('Edge must have valid from and to identifiers.');
    }
    if (!this.nodes.has(edge.from) || !this.nodes.has(edge.to)) {
      throw new Error('Both from and to nodes must exist in the graph.');
    }
    const neighbors = this.adjacency.get(edge.from)!;
    neighbors.add(edge.to);
  }

  /**
   * Returns the adjacency list for a given node.
   * @param nodeId Node identifier.
   */
  getNeighbors(nodeId: string): Set<string> {
    return this.adjacency.get(nodeId) ?? new Set();
  }

  /**
   * Checks if a node exists.
   * @param nodeId Node identifier.
   */
  hasNode(nodeId: string): boolean {
    return this.nodes.has(nodeId);
  }

  /**
   * Retrieves a node by id.
   * @param nodeId Node identifier.
   */
  getNode(nodeId: string): ActionNode | undefined {
    return this.nodes.get(nodeId);
  }
}

/**
 * Recommendation Service
 *
 * Consumes anomaly scores, builds a graph, runs BFS to find optimal remediation paths,
 * and caches results using an LRU cache.
 */
export class RecommendationService {
  private graph: ActionGraph;
  private cache: LRU<string, string[]>;

  constructor(cacheOptions?: LRU.Options<string, string[]>) {
    this.graph = new ActionGraph();
    this.cache = new LRU<string, string[]>({
      max: 500,
      ttl: 1000 * 60 * 10, // 10 minutes
      ...cacheOptions,
    });
    this.initializeGraph();
  }

  /**
   * Populates the action graph with static data.
   * In a real system this could be loaded from a DB or external service.
   */
  private initializeGraph(): void {
    // Example nodes
    const nodes: ActionNode[] = [
      { id: 'root', description: 'Root anomaly source' },
      { id: 'restart_service', description: 'Restart the affected service' },
      { id: 'scale_up', description: 'Scale up resources' },
      { id: 'clear_cache', description: 'Clear application cache' },
      { id: 'notify_ops', description: 'Notify operations team' },
    ];

    // Example edges (directed)
    const edges: Edge[] = [
      { from: 'root', to: 'restart_service' },
      { from: 'root', to: 'scale_up' },
      { from: 'restart_service', to: 'clear_cache' },
      { from: 'restart_service', to: 'notify_ops' },
      { from: 'scale_up', to: 'notify_ops' },
    ];

    for (const node of nodes) {
      this.graph.addNode(node);
    }
    for (const edge of edges) {
      this.graph.addEdge(edge);
    }
  }

  /**
   * Public API to get remediation path for a given anomaly.
   * @param anomaly AnomalyScore object.
   * @returns Ordered list of action IDs representing the optimal path.
   */
  async getRemediationPath(anomaly: AnomalyScore): Promise<string[]> {
    this.validateAnomaly(anomaly);

    // Check cache first
    const cached = this.cache.get(anomaly.id);
    if (cached) {
      return cached;
    }

    // Perform BFS from 'root' (or anomaly.id if graph contains it)
    const sourceNodeId = this.graph.hasNode(anomaly.id) ? anomaly.id : 'root';
    const path = this.bfsShortestPath(sourceNodeId, (nodeId) => this.isRemediationNode(nodeId));

    if (!path) {
      throw new Error(`No remediation path found for anomaly ${anomaly.id}`);
    }

    // Cache result
    this.cache.set(anomaly.id, path);
    return path;
  }

  /**
   * Validates the structure of an AnomalyScore.
   * @param anomaly AnomalyScore to validate.
   */
  private validateAnomaly(anomaly: AnomalyScore): void {
    if (!anomaly) {
      throw new Error('AnomalyScore object is required.');
    }
    if (typeof anomaly.id !== 'string' || anomaly.id.trim() === '') {
      throw new Error('AnomalyScore.id must be a non‑empty string.');
    }
    if (typeof anomaly.score !== 'number' || isNaN(anomaly.score)) {
      throw new Error('AnomalyScore.score must be a valid number.');
    }
    if (typeof anomaly.timestamp !== 'number' || isNaN(anomaly.timestamp)) {
      throw new Error('AnomalyScore.timestamp must be a valid number.');
    }
  }

  /**
   * Determines if a node is considered a remediation action.
   * For this example, any node other than 'root' qualifies.
   * @param nodeId Node identifier.
   */
  private isRemediationNode(nodeId: string): boolean {
    return nodeId !== 'root';
  }

  /**
   * Breadth‑First Search to find the shortest path from a source node
   * to any node satisfying