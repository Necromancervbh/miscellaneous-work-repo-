/**
 * Custom Error Definitions for Anomaly Insight End-to-End Pipeline
 */
export class ProcessingError extends Error {
  constructor(message, code = 'ERR_PROCESSING') {
    super(message);
    this.name = 'ProcessingError';
    this.code = code;
  }
}
