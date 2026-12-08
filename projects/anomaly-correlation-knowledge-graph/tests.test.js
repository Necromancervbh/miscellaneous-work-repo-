import { describe, it, expect } from 'vitest';
import { computeAnomalyCorrelation } from '../knowledge_graph_service';

describe('Anomaly Correlation Knowledge Graph Service', () => {
  // Normal input test
  it('should correctly compute correlation for typical data', () => {
    const input = [
      { anomalyScore: 0.8, relatedScore: 0.6 },
      { anomalyScore: 0.5, relatedScore: 0.4 },
      { anomalyScore: 0.9, relatedScore: 0.7 },
    ];
    const result = computeAnomalyCorrelation(input);
    // Expected value depends on the implementation; using a placeholder tolerance check
    expect(result).toBeCloseTo(0.95, 2);