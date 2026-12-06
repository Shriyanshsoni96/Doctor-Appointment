import { notFound } from '../lib/app-error.js';
import { corsHeaders, getHeader, preflightResponse } from '../lib/http.js';
import { getConfig } from '../lib/config.js';
import { toErrorResult } from './error-handler.js';
import type { LambdaHandler } from './handler.js';

/**
 * Small internal router: one Lambda per domain (ARCHITECTURE §3.1).
 * Routes are keyed by `${httpMethod} ${resource}` exactly as API Gateway reports them,
 * e.g. 'GET /me' or 'GET /appointments/{id}'. Each route is a full createHandler(), so
 * every route carries its own role list and account check.
 *
 * OPTIONS (CORS preflight) is answered here for every route: API Gateway forwards it
 * unauthenticated, and SAM's built-in CORS cannot echo one of several allowed origins.
 */
export function createRouter(routes: Record<string, LambdaHandler>): LambdaHandler {
  return async (event, context) => {
    const origin = getHeader(event.headers, 'Origin');
    if (event.httpMethod === 'OPTIONS') {
      return preflightResponse(origin, getConfig().allowedOrigins);
    }

    const route = routes[`${event.httpMethod} ${event.resource}`];
    if (route) return route(event, context);

    // API Gateway only forwards configured routes, so this means a template/router mismatch.
    const headers = corsHeaders(origin, getConfig().allowedOrigins);
    return toErrorResult(
      notFound('Route'),
      context.awsRequestId || event.requestContext.requestId,
      headers,
    );
  };
}
