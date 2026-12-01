import { describe, it, expect, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execFileAsync = promisify(execFile);
const PYTHON_SCRIPT = path.resolve(__dirname, '../gateway_service.py');

/**
 * Helper to invoke the Python gateway service with a JSON payload.
 * Assumes the script reads JSON from stdin and writes JSON to stdout.
 *
 * @param {object} payload - The request payload to send.
 * @returns {Promise<object>} - Parsed JSON response from the script.
 */
async function invokeGateway(payload) {
  const { stdout, stderr } = await execFileAsync('python', [PYTHON_SCRIPT], {
    input: JSON.stringify(payload),
    maxBuffer: 1024 * 1024,
  });

  if (stderr) {
    throw new Error(`Gateway error: ${stderr}`);
  }

  try {
    return JSON.parse(stdout);
  } catch (e) {
    throw new Error(`Invalid JSON response: ${stdout}`);
  }
}

describe('Anomaly Correlation API Gateway - gateway_service.py', () => {
  describe('Normal input', () => {
    it('should return a successful correlation result for valid data', async () => {
      const payload = {
        sensorId: 'sensor-123',
        values: [10, 20, 30, 40, 50],
        threshold: 0.5,
      };

      const response = await invokeGateway(payload);
      expect(response).toHaveProperty('correlation');
      expect(typeof response.correlation).toBe('number');
      expect(response.correlation).toBeGreaterThanOrEqual(-1);
      expect(response.correlation).toBeLessThanOrEqual(1);
      expect(response).toHaveProperty('status', 'success');
    });
  });

  describe('Edge cases', () => {
    it('should handle an empty payload gracefully', async () => {
      const payload = {};

      const response = await invokeGateway(payload);
      expect(response).toHaveProperty('status', 'error');
      expect(response).toHaveProperty('message');
    });

    it('should handle zero values in the dataset', async () => {
      const payload = {
        sensorId: 'sensor-zero',
        values: [0, 0, 0, 0],
        threshold: 0,
      };

      const response = await invoke