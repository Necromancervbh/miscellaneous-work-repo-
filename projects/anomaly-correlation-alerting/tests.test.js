import { describe, it, expect } from 'vitest';
import {
  calculateCorrelation,
  shouldAlert,
  ALERT_THRESHOLD,
} from './alerting_service';

describe('Anomaly Correlation Alerting Service', () => {
  // ---------- Normal Input ----------
  it('calculates correlation for typical positive series', () => {
    const seriesA = [1, 2, 3, 4, 5];
    const seriesB = [2, 4, 6, 8, 10];
    const corr = calculateCorrelation(seriesA, seriesB);
    // Perfect positive correlation should be close to 1
    expect(corr).toBeCloseTo(1, 5);
    expect(shouldAlert(corr)).toBe(false);
  });

  it('detects alert when correlation exceeds the threshold', () => {
    const seriesA = [10, 20, 30, 40, 50];
    const seriesB = [10, 20, 30, 40, 50];
    const corr = calculateCorrelation(seriesA, seriesB);
    expect