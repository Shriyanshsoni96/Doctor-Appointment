import type { APIGatewayProxyResult } from 'aws-lambda';

/** Headers on every response: no caching of private data, no MIME sniffing, HTTPS only. */
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};

/** Echo the request Origin only if it is on the allow-list (no wildcard CORS). */
export function corsHeaders(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): Record<string, string> {
  if (!origin || !allowedOrigins.includes(origin)) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'false',
    Vary: 'Origin',
  };
}

/** Request headers browsers may send cross-origin (API_SPEC §1). */
const ALLOWED_REQUEST_HEADERS = 'Authorization, Content-Type, Idempotency-Key';
const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';

/**
 * CORS preflight answer. Only allow-listed origins get Access-Control-Allow-* headers;
 * for any other origin the browser blocks the real request.
 */
export function preflightResponse(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): APIGatewayProxyResult {
  const cors = corsHeaders(origin, allowedOrigins);
  const allowed = 'Access-Control-Allow-Origin' in cors;
  return {
    statusCode: 204,
    headers: {
      ...cors,
      ...(allowed
        ? {
            'Access-Control-Allow-Methods': ALLOWED_METHODS,
            'Access-Control-Allow-Headers': ALLOWED_REQUEST_HEADERS,
            'Access-Control-Max-Age': '600',
          }
        : {}),
      'Cache-Control': 'no-store',
    },
    body: '',
  };
}

export function jsonResponse(
  statusCode: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { ...SECURITY_HEADERS, ...extraHeaders },
    body: payload === undefined ? '' : JSON.stringify(payload),
  };
}

/** Case-insensitive header lookup (API Gateway preserves client casing). */
export function getHeader(
  headers: Record<string, string | undefined> | null | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return undefined;
}
