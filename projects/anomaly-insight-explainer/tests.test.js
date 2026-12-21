import { describe, it, expect } from 'vitest';
import { explainAnomaly } from './insightExplainer';

describe('explainAnomaly', () => {
  // Normal input
  it('should return a meaningful explanation for a typical positive value', () => {
    const result = explainAnomaly(42);
    expect(typeof result).toBe('string');
    expect(result).toContain('42');
    expect(result).toMatch(/anomaly|insight|explain/i);
  });

  // Edge case: zero
  it('should handle zero correctly', () => {
    const result = explainAnomaly(0);
    expect(typeof result).toBe('string');
    expect(result).toContain('0');
    // Assuming zero is not considered an anomaly
    expect(result.toLowerCase()).not.toContain('anomaly');
  });

  // Edge case: null
  it('should handle null input gracefully', () => {
    const result = explainAnomaly(null as any);
    expect(typeof result).toBe('string');
    expect(result.toLowerCase()).toContain('invalid');
  });

  // Edge case: undefined
  it('should handle undefined input gracefully', () => {
    const result = explainAnomaly(undefined as any);
    expect(typeof result).toBe('string');
    expect(result.toLowerCase()).toContain('invalid');
  });

  // Edge case: negative numbers
  it('should correctly explain negative values', () => {
    const result = explainAnomaly(-15);
    expect(typeof result).toBe('string');
    expect(result).toContain('-15');
    // Assuming negative values are treated as anomalies
    expect(result.toLowerCase()).toContain('anomaly');
  });

  // Boundary condition: maximum safe integer
  it('should handle Number.MAX_SAFE_INTEGER without error', () => {
    const max = Number.MAX_SAFE_INTEGER;
    const result = explainAnomaly(max);
    expect(typeof result).toBe('string');
    expect(result).toContain(max.toString());
  });

  // Boundary condition: minimum safe integer
  it('should handle Number.MIN_SAFE_INTEGER without error', () => {
    const min = Number.MIN_SAFE_INTEGER;
    const result = explainAnomaly(min);
    expect(typeof result).toBe('string');
    expect(result).toContain(min.toString());
  });

  // Boundary condition: extremely large number (beyond safe integer)
  it('should handle extremely large numbers gracefully', () => {
    const huge = 1e100;
    const result = explainAnomaly(huge);
    expect(typeof result).toBe('string');
    expect(result).toContain('1e+100');
  });

  // Edge case: NaN
  it('should handle NaN input as invalid', () => {
    const result = explainAnomaly(NaN);
    expect(typeof result).toBe('string');
    expect(result.toLowerCase()).toContain('invalid');
  });

  // Edge case: empty string (if function accepts any)
  it('should handle empty string input as invalid', () => {
    const result = explainAnomaly('' as any);
    expect(typeof result).toBe('string');
    expect(result.toLowerCase()).toContain('invalid');
  });
});