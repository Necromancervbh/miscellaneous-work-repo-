/**
 * Pipeline Middleware Interceptor for Anomaly Insight Explainer
 */
export function createMiddleware(handler) {
  return async (ctx, next) => {
    await handler(ctx);
    return next();
  };
}
