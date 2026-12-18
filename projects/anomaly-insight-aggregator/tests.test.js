import { describe, it, expect } from 'vitest';
import { aggregateInsights } from './insightAggregator';

describe('aggregateInsights', () => {
  it('should correctly aggregate a normal array of positive numbers', () => {
    const data = [1, 2, 3, 4, 5];
    const result = aggregateInsights(data);
    expect(result).toEqual({
      sum: 15,
      avg: 3,
      min: 1,
      max: 5,
      count: 5,
    });
  });

  it('should handle an empty array', () => {
    const result = aggregateInsights([]);
    expect(result).toEqual({
      sum: 0,
      avg: 0,
      min: null,
      max: null,
      count: 0,
    });
  });

  it('should correctly aggregate an array containing only zeros', () => {
    const data = [0, 0, 0];
    const result = aggregateInsights(data);
    expect(result).toEqual({
      sum: 0,
      avg: 0,
      min: 0,
      max: 0,
      count: 3,
    });
  });

  it('should throw a TypeError when input is null', () => {
    // @ts-ignore: intentional misuse for test
    expect(() => aggregateInsights(null)).toThrow(TypeError);
  });

  it('should correctly aggregate an array with negative