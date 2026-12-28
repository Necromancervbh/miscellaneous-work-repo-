import { describe, it, expect } from 'vitest';
import { runPipeline } from './pipelineOrchestrator';

describe('pipelineOrchestrator', () => {
  it('processes normal input correctly', async () => {
    const input = { data: [10, 20, 30, 40, 50] };
    const result = await runPipeline(input);
    expect(result).toBeDefined();
    expect(result).toHaveProperty('anomalies');
    expect(Array.isArray(result.anomalies)).toBe(true);
    // Assuming no anomalies in a perfectly linear series
    expect(result.anomalies.length).toBe(0);
  });

  it('handles empty data array', async () => {
    const input = { data: [] };
    const result = await runPipeline(input);
    expect(result).toBeDefined();
    expect(result.anomalies).toEqual([]);
  });

  it('handles zero values', async () => {
    const input = { data: [0, 0, 0, 0] };
    const result = await runPipeline(input);
    expect(result).toBeDefined();
    // Zeroes may be considered normal; expect no anomalies
    expect(result.anomalies).toEqual([]);
  });

  it('throws an error for null input', async () => {
    await expect(runPipeline(null)).reject