import { describe, it, expect } from 'vitest';
import { calculateAnomalyCorrelation } from '../explainability_service';

// Helper to generate a simple increasing series
const generateSeries = (length, start = 0, step = 1) =>
  Array.from({ length }, (_, i) => start + i * step);

describe('Anomaly Correlation Explainability Service', () => {
  // Normal input tests
  it('should return a correlation close to 1 for perfectly positively correlated series', () => {
    const seriesA = generateSeries(10);
    const seriesB = generateSeries(10);
    const result = calculateAnomalyCorrelation(seriesA, seriesB);
    expect(result).toBeCloseTo(1, 5);
  });

  it('should return a correlation close to -1 for perfectly negatively correlated series', () => {
    const seriesA = generateSeries(10);
    const seriesB = generateSeries(10).map(v => -v);
    const result = calculateAnomalyCorrelation(seriesA, seriesB);
    expect(result).toBeCloseTo(-1, 5);
  });

  it('should return a correlation near 0 for uncorrelated random series', () => {
    const seriesA = generateSeries(20, 0, 1);
    const seriesB = seriesA.map(() => Math.random() * 100);
    const result = calculateAnomalyCorrelation(seriesA, seriesB);
    expect(result).toBeCloseTo(0, 1); // allow some tolerance
  });

  // Edge case: empty input
  it('should throw an error when both series are empty', () => {
    expect(() => calculateAnomalyCorrelation([], [])).toThrowError();
  });

  // Edge case: one empty series
  it('should throw an error when one series is empty', () => {
    const series = generateSeries(5);
    expect(() => calculateAnomalyCorrelation(series, [])).toThrowError();
    expect(() => calculateAnomalyCorrelation([], series)).toThrowError();
  });

  // Edge case: null input
  it('should throw an error when inputs are null', () => {
    // @ts-ignore – intentionally passing null to test validation
    expect(() => calculateAnomalyCorrelation(null, null)).toThrowError();
    // @ts-ignore
    expect(() => calculateAnomalyCorrelation(null, [1, 2, 3])).toThrowError();
    // @ts-ignore
    expect(() => calculateAnomalyCorrelation([1, 2, 3], null)).toThrowError();
  });

  // Edge case: undefined input
  it('should throw an error when inputs are undefined', () => {
    // @ts-ignore
    expect(() => calculateAnomalyCorrelation(undefined, undefined)).toThrowError();
    // @ts-ignore
    expect(() => calculateAnomalyCorrelation(undefined, [1, 2, 3])).toThrowError();
    // @ts-ignore
    expect(() => calculateAnomalyCorrelation([1, 2, 3], undefined)).toThrowError();
  });

  // Edge case: negative numbers
  it('should correctly handle series containing negative numbers', () => {
    const seriesA = [-5, -4, -3, -2, -