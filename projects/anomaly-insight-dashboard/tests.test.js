import { describe, it, expect, vi } from 'vitest';
import {
  calculateAnomalyScore,
  normalizeValues,
  getDashboardData,
} from '../projects/anomaly-insight-dashboard/api';

// Mock fetch for getDashboardData if it uses global fetch
global.fetch = vi.fn();

describe('calculateAnomalyScore', () => {
  it('should return correct score for normal input', () => {
    const input = [10, 12, 9, 11, 13];
    const score = calculateAnomalyScore(input);
    // Assuming the score is the standard deviation
    const expected = Math.sqrt(
      input.reduce((sum, v) => sum + Math.pow(v - 11, 2), 0) / input.length,
    );
    expect(score).toBeCloseTo(expected);
  });

  it('should handle empty array gracefully', () => {
    const score = calculateAnomalyScore([]);
    expect(score).toBe(0);
  });

  it('should handle array with a single zero value', () => {
    const score = calculateAnomalyScore([0]);
    expect(score).toBe(0);
  });

  it('should handle null values inside the array', () => {
    const input = [5, null as any, 7];
    const score = calculateAnomalyScore(input);
    // Assuming null is treated as 0
    const expected = Math.sqrt(
      [5, 0, 7].reduce((sum, v) => sum + Math.pow(v - 4, 2), 0) / 3,
    );
    expect(score).toBeCloseTo(expected);
  });

  it('should handle negative numbers correctly', () => {
    const input = [-5, -10, -3];
    const score = calculateAnomalyScore(input);
    const mean = input.reduce((a, b) => a + b, 0) / input.length;
    const expected = Math.sqrt(
      input.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / input.length,
    );
    expect(score).toBeCloseTo(expected);
  });
});

describe('normalizeValues', () => {
  it('should normalize a typical range of numbers', () => {
    const values = [10, 20, 30];
    const result = normalizeValues(values, 0, 100);
    expect(result).toEqual([0.1, 0.2, 0.3]);
  });

  it('should return empty array when input is empty', () => {
    const result = normalizeValues([], 0, 1);
    expect(result).toEqual([]);
  });

  it('should handle zero range (min === max) by returning zeros', () => {
    const values = [5, 5, 5];
    const result = normalizeValues(values, 5, 5);
    expect(result).toEqual([0, 0, 0]);
  });

  it('should treat null values as 0 before normalization', () => {
    const values = [null as any, 10, 20];
    const result