import { describe, it, expect } from 'vitest';
import analyticsService from '../analytics_service';

// Assuming the service exposes a function called `calculateAnomalyCorrelation`
// that accepts an array of numeric values and returns a correlation coefficient.
const { calculateAnomalyCorrelation } = analyticsService || {};

describe('Anomaly Correlation Analytics Service', () => {
  // Normal input test
  it('should correctly calculate correlation for a typical dataset', () => {
    const data = [1, 2, 3, 4, 5, 6];
    const result = calculateAnomalyCorrelation(data);
    // Expected result depends on the algorithm; here we assert it returns a number within [-1, 1]
    expect(typeof result).toBe('number');
    expect(result).toBeGreaterThanOrEqual(-1);
    expect(result).toBeLessThanOrEqual(1);
  });

  // Edge case: empty array
  it('should handle an empty array gracefully', () => {
    const data = [];
    expect(() => calculateAnomalyCorrelation(data)).toThrowError(/empty|no data/i);
  });

  // Edge case: array containing zeroes only
  it('should handle an array of zeros', () => {
    const data = [0, 0, 0, 0];
    const result = calculateAnomalyCorrelation(data);
    // Correlation is undefined for constant series; service may return NaN or throw.
    if (Number.isNaN(result)) {
      expect(result).toBeNaN();
    } else {
      expect(() => calculateAnomalyCorrelation(data)).toThrowError(/constant|undefined/i);
    }
  });

  // Edge case: null input
  it('should throw an error when input is null', () => {
    expect(() => calculateAnomalyCorrelation(null)).toThrowError(/null|invalid/i);
  });

  // Edge case: undefined input
  it('should throw an error when input is undefined', () => {
    expect(() => calculateAnomalyCorrelation(undefined)).toThrowError(/undefined|invalid/i);
  });

  // Edge case: non‑array input
  it('should throw an error for non‑array inputs', () => {
    const data = 'not an array';
    expect(() => calculateAnomalyCorrelation(data)).toThrowError(/array/i);
  });

  // Edge case: array with negative numbers
  it('should correctly process arrays containing negative numbers', () => {
    const data = [-5, -3, -1, 0, 2, 4];
    const result = calculateAnomalyCorrelation(data);
    expect(typeof result).toBe('number');
    expect(result).toBeGreaterThanOrEqual(-1);
    expect(result).toBeLessThanOrEqual(1);
  });

  // Boundary condition: very large numbers (close to Number.MAX_SAFE_INTEGER)
  it('should handle very large numeric values without overflow', () => {
    const max = Number.MAX_SAFE_INTEGER;
    const data = [max - 2, max - 1, max];
    const result = calculateAnomalyCorrelation(data);
    expect(typeof result).toBe('number');
    expect(result).toBeGreaterThanOrEqual(-1);
    expect(result).toBeLessThanOrEqual(1);
  });