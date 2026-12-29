import { describe, it, expect } from 'vitest';
import { aggregateInsights } from './aggregatorService';

describe('Anomaly Insight Aggregator Service - aggregateInsights', () => {
  // Normal input
  it('should correctly aggregate a typical array of positive numbers', () => {
    const data = [10, 20, 30, 40, 50];
    const result = aggregateInsights(data);
    expect(result).toEqual({
      total: 150,
      average: 30,
      max: 50,
      min: 10,
      count: 5,
      anomaliesCount: 0, // assuming no anomalies in normal data
    });
  });

  // Edge case: empty array
  it('should handle an empty array gracefully', () => {
    const data: number[] = [];
    const result = aggregateInsights(data);
    expect(result).toEqual({
      total: 0,
      average: 0,
      max: null,
      min: null,
      count: 0,
      anomaliesCount: 0,
    });
  });

  // Edge case: array containing zero
  it('should correctly include zero values in aggregation', () => {
    const data = [0, 5, 10];
    const result = aggregateInsights(data);
    expect(result.total).toBe(15);
    expect(result.average).toBeCloseTo(5);
    expect(result.max).toBe(10);
    expect(result.min).toBe(0);
    expect(result.count).toBe(3);
  });

  // Edge case: null input
  it('should throw an error when input is null', () => {
    // @ts-ignore – intentionally passing null to test error handling
    expect(() => aggregateInsights(null)).toThrowError(/invalid input/i);
  });

  // Edge case: undefined input
  it('should throw an error when input is undefined', () => {
    // @ts-ignore – intentionally passing undefined to test error handling
    expect(() => aggregateInsights(undefined)).toThrowError(/invalid input/i);
  });

  // Edge case: array with negative numbers
  it('should correctly aggregate an array containing negative numbers', () => {
    const data = [-10, -20, 30, 40];
    const result = aggregateInsights(data);
    expect(result.total).toBe(40);
    expect(result.average).toBeCloseTo(10);
    expect(result.max).toBe(40);
    expect(result.min).toBe(-20);
    expect(result.count).toBe(4);
  });

  // Boundary condition: single element array
  it('should handle a single-element array correctly', () => {
    const data = [42];
    const result = aggregateInsights(data);
    expect(result).toEqual({
      total: 42,
      average: 42,
      max: 42,
      min: 42,
      count: 1,
      anomaliesCount: 0,
    });
  });

  // Boundary condition: very large numbers (close to Number.MAX_SAFE_INTEGER)
  it('should correctly aggregate numbers near Number.MAX_SAFE_INTEGER', () => {
    const maxSafe = Number.MAX_SAFE_INTEGER;
    const data = [maxSafe - 1, 1];
    const result = aggregateInsights