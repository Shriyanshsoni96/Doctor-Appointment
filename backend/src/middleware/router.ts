import { notFound } from '../lib/app-error.js';
import { getHeader, corsHeaders } from '../lib/http.js';
import { getConfig } from '../lib/config.js';
import { toErrorResult } from './error-handler.js';
import type { LambdaHandler } from './handler.js';

/**
 * Small internal router: one Lambda per domain (ARCHITECTURE §3.1).
 * Routes are keyed by `${httpMethod} ${resource}` exactly as API Gateway reports them,
 * e.g. 'GET /me' or 'GET /appointments/{id}'. Each route is a full createHandler(), so
 * every route carries its own role list and account check.
 */
export function createRouter(routes: Record<string, LambdaHandler>): LambdaHandler {
  return async (event, context) => {
    const route = routes[`${event.httpMethod} ${event.resource}`];
    if (route) return route(event, context);

    // API Gateway only forwards configured routes, so this means a template/router mismatch.
    const headers = corsHeaders(getHeader(event.headers, 'Origin'), getConfig().allowedOrigins);
    return toErrorResult(
      notFound('Route'),
      context.awsRequestId || event.requestContext.requestId,
      headers,
    );
  };
}
