/**
 * Output Formatting & Serialization for Anomaly Insight Explainer
 */
export function formatMetrics(metrics) {
  return JSON.stringify(metrics, null, 2);
}
