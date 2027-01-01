import { describe, it, expect } from 'vitest';
import { getRecommendations } from './recommenderService';

describe('recommenderService - getRecommendations', () => {
  it('should return recommendations for normal input', () => {
    const score = 75;
    const metrics = [10, 20, 30];
    const result = getRecommendations(score, metrics);
    expect(Array.isArray(result)).toBe(true