import { promises as fs } from 'fs';

/**
 * Represents an anomaly score for a specific metric.
 */
export interface AnomalyScore {
  /** Name of the metric, e.g., 'cpu_usage' */
  metric: string;
  /** Anomaly score, typically in the range [0, 1] */
  score: number;
}

/**
 * Enumerates possible root causes.
 */
export const ROOT_CAUSES = [
  'CPU_Overload',
  'MemoryLeak',
  'DiskIOIssue',
  'NetworkLatency',
] as const;
export type RootCause = typeof ROOT_CAUSES[number];

/**
 * Describes a remediation action for a root cause.
 */
export interface RemediationAction {
  /** The inferred root cause */
  rootCause: RootCause;
  /** Short title of the remediation */
  action: string;
  /** Optional detailed description */
  description?: string;
}

/**
 * Parameters for a Gaussian likelihood model.
 *   f(x) = (1 / (σ * √(2π))) * exp(-0.5 * ((x - μ) / σ)²)
 */
interface LikelihoodParams {
  mean: number;
  std: number;
}

/**
 * Prior probabilities for each root cause. Must sum to 1.
 */
const PRIOR_PROBABILITIES: Record<RootCause, number> = {
  CPU_Overload: 0.25,
  MemoryLeak: 0.25,
  DiskIOIssue: 0.25,
  NetworkLatency: 0.25,
};

/**
 * Expected anomaly score distribution per metric for each root cause.
 * If a metric is missing for a root cause, a default low likelihood is applied.
 */
const LIKELIHOOD_MODEL: Record<RootCause, Record<string, LikelihoodParams>> = {
  CPU_Overload: {
    cpu_usage: { mean: 0.9, std: 0.05 },
    memory_usage: { mean: 0.4, std: 0.1 },
    disk_io: { mean: 0.3, std: 0.1 },
    network_latency: { mean: 0.2, std: 0.1 },
  },
  MemoryLeak: {
    cpu_usage: { mean: 0.5, std: 0.1 },
    memory_usage: { mean: 0.95, std: 0.04 },
    disk_io: { mean: 0.4, std: 0.1 },
    network_latency: { mean: 0.2, std: 0.1 },
  },
  DiskIOIssue: {
    cpu_usage: { mean: 0.4, std: 0.1 },
    memory_usage: { mean: 0.3, std: 0.1 },
    disk_io: { mean: 0.92, std: 0.05 },
    network_latency: { mean: 0.3, std: 0.1 },
  },
  NetworkLatency: {
    cpu_usage: { mean: 0.3, std: 0.1 },
    memory_usage: { mean: 0.3, std: 0.1 },
    disk_io: { mean: 0.3, std: 0.1 },
    network_latency: { mean: 0.93, std: 0.04 },
  },
};

/**
 * Mapping from root cause to possible remediation actions.
 */
const REMEDIATION_MAP: Record<RootCause, RemediationAction[]> = {
  CPU_Overload: [
    {
      rootCause: 'CPU_Overload',
      action: 'Scale CPU resources',
      description: 'Add more CPU cores or increase instance size.',
    },
    {
      rootCause: 'CPU_Overload',
      action: 'Optimize CPU intensive processes',
      description: 'Profile and refactor high CPU usage code paths.',
    },
  ],
  MemoryLeak: [
    {
      rootCause: 'MemoryLeak',
      action: 'Restart leaking service',
      description: 'Temporarily restart the service to free memory.',
    },
    {
      rootCause: 'MemoryLeak',
      action: 'Investigate memory allocation',
      description: 'Use profiling tools to locate leaks.',
    },
  ],
  DiskIOIssue: [
    {
      rootCause: 'DiskIOIssue',
      action: 'Upgrade storage tier',
      description: 'Move to SSD or higher IOPS storage.',
    },
    {
      rootCause: 'DiskIOIssue',
      action: 'Optimize disk access patterns',
      description: 'Batch writes and reduce random reads.',
    },
  ],
  NetworkLatency: [
    {
      rootCause: 'NetworkLatency',
      action: 'Check network routes',
      description: 'Ensure no misrouted traffic or bottlenecks.',
    },
    {
      rootCause: 'NetworkLatency',
      action: 'Increase bandwidth',
      description: 'Provision higher network bandwidth or QoS.',
    },
  ],
};

/**
 * Computes the Gaussian probability density for a given value.
 * @param x Observed value.
 * @param params Mean (μ) and standard deviation (σ).
 * @returns Probability density f(x).
 */
function gaussianPdf(x: number, params: LikelihoodParams): number {
  const { mean, std } = params;
  if (std <= 0) {
    return 0;
  }
  const coeff = 1 / (std * Math.sqrt(2 * Math.PI));
  const exponent = -0.5 * Math.pow((x - mean) / std, 2);
  return coeff * Math.exp(exponent);
}

/**
 * Validates the input anomaly scores.
 * @param scores Array of AnomalyScore objects.
 * @throws Error if validation fails.
 */
function validateAnomalyScores(scores: AnomalyScore[]): void {
  if (!Array.isArray(scores)) {
    throw new TypeError('Anomaly scores must be an array.');
  }
  if (scores.length === 0) {
    throw new Error('Anomaly scores array cannot be empty.');
  }
  for (const [index, s] of scores.entries()) {
    if (typeof s !== 'object' || s === null) {
      throw new TypeError(`Anomaly score at index ${index} must be an object.`);
    }
    if (typeof s.metric !== 'string' || s.metric.trim() === '') {