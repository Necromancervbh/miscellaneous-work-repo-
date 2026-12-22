import { describe, it, expect } from 'vitest';
import { analyzeMetrics } from './gatewayServer';

describe('analyzeMetrics', () => {
  // Normal input
  it('should identify anomalies for normal positive input', () => {
    const metrics = [10, 55, 70, 120, 30];
    const threshold = 60;
    const result = analyzeMetrics(metrics, threshold);
    expect(result).toEqual({
      anomalies: [70, 120],
      count: 2,
    });
  });

  // Edge case: empty array
  it('should return empty result for an empty metrics array', () => {
    const metrics: number[] = [];
    const threshold = 50;
    const result = analyzeMetrics(metrics, threshold);
    expect(result).toEqual({
      anomalies: [],
      count: 0,
    });
  });

  // Edge case: zero values
  it('should correctly handle zero values with zero threshold', () => {