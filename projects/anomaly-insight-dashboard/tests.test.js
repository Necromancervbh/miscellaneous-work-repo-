import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as dashboardController from '../dashboardController';

// Mock any external services the controller might use
// Adjust the path and mock implementation according to your actual codebase
vi.mock('../services/insightService', () => ({
  fetchInsights: vi.fn(),
}));

import { fetchInsights } from '../services/insightService';

describe('dashboardController - getAnomalyInsights', () => {
  const defaultParams = {
    startDate: '2024-01-01',
    endDate: '2024-01-31',
    metricId: 42,
    threshold: 10,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return insights for normal input', async () => {
    const mockResponse = [{ id: 1, value: 15 }, { id: 2, value: 20 }];
    fetchInsights.mockResolvedValueOnce(mockResponse);

    const result = await dashboardController.getAnomalyInsights(defaultParams);

    expect(fetchInsights).toHaveBeenCalledOnce();
    expect(fetchInsights).toHaveBeenCalledWith(defaultParams);
    expect(result).toEqual(mockResponse);
  });

  it('should handle empty result set gracefully', async () => {
    fetchInsights.mockResolvedValueOnce([]);

    const result = await dashboardController.getAnomalyInsights(defaultParams);

    expect(result).toEqual([]);
  });

  it('should treat zero threshold as valid and return matching insights', async () => {
    const zeroThresholdParams = { ...defaultParams, threshold: 0 };
    const mockResponse = [{ id: 3, value: 0 }];
    fetchInsights.mockResolvedValueOnce(mockResponse);

    const result = await dashboardController.getAnomalyInsights(zeroThresholdParams);

    expect(fetchInsights).toHaveBeenCalledWith(zeroThresholdParams);
    expect(result).toEqual(mockResponse);
  });

  it('should reject negative threshold with a validation error', async () => {
    const negativeParams = { ...defaultParams, threshold: -5 };

    await expect(
      dashboardController.getAnomalyInsights(negativeParams)
    ).rejects.toThrow('Threshold must be a non‑negative number');
  });

  it('should reject null metricId with a validation error', async () => {
    const nullMetricParams = { ...defaultParams, metricId: null };

    await expect(
      dashboardController.getAnomalyInsights(nullMetricParams)
    ).rejects.toThrow('Metric ID is required');
  });

  it('should handle missing startDate (empty string) as validation error', async () => {
    const emptyStartParams = { ...defaultParams, startDate: '' };

    await expect(
      dashboardController.getAnomalyInsights(emptyStartParams)
    ).rejects.toThrow('Start date is required');
  });

  it('should handle startDate after endDate as boundary condition error', async () => {
    const reversedDatesParams = {
      ...defaultParams,
      startDate: '2024-02-01',
      endDate: '2024-01-01',
    };

    await expect(
      dashboardController.getAnomalyInsights(reversedDatesParams)
    ).rejects.toThrow('Start date must be before end date');
  });

  it('should correctly process the maximum allowed date range (boundary condition)', async () => {
    const maxRangeParams = {
      ...defaultParams,
      startDate: '2023-01-01',
      endDate: '2023-12-31',
    };
    const mockResponse = [{ id: 4, value: 30 }];
    fetchInsights.mockResolvedValueOnce(mockResponse);

    const result = await dashboardController.getAnomalyInsights(maxRangeParams);

    expect(fetchInsights).toHaveBeenCalledWith(maxRange