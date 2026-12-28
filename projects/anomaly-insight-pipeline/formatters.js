/**
 * Output Formatting & Serialization for Anomaly Insight End-to-End Pipeline
 */
export function formatMetrics(metrics) {
  return JSON.stringify(metrics, null, 2);
}
