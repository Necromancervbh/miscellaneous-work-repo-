import { describe, it, expect } from 'vitest';
import { calculateEngineeringMetric } from './index.js';

describe('calculateEngineeringMetric', () => {
  // Normal input tests
  it('should return correct result for typical positive numbers', () => {
    // Example: metric = (force * distance) / area
    const result = calculateEngineeringMetric({ force: 100, distance: 2, area: 50 });
    expect(result).toBeCloseTo(4);
  });

  it('should correctly handle floating point inputs', () => {
    const result = calculateEngineeringMetric({ force: 12.5, distance: 3.2, area: 4.1 });
    expect(result).toBeCloseTo((12.5 * 3.2) / 4.1);
  });

  // Edge case tests
  it('should return 0 when force is 0', () => {
    const result = calculateEngineeringMetric({ force: 0, distance: 10, area: 5 });
    expect(result).toBe(0);
  });

  it('should return 0 when distance is 0', () => {
    const result = calculateEngineeringMetric({ force: 10, distance: 0, area: 5 });
    expect(result).toBe(0);
  });

  it('should throw an error when area is 0 (division by zero)', () => {
    expect(() => calculateEngineeringMetric({ force: 10, distance: 5, area: 0 })).toThrow();
  });

  it('should throw an error when any argument is null', () => {
    expect(() => calculateEngineeringMetric({ force: null, distance: 5, area: 10 })).toThrow();
    expect(() => calculateEngineeringMetric({ force: 5, distance: null, area: 10 })).toThrow();
    expect(() => calculateEngineeringMetric({ force: 5, distance: 10, area: null })).toThrow();
  });

  it('should throw an error when any argument is undefined', () => {
    expect(() => calculateEngineeringMetric({ force: undefined, distance: 5