/**
 * Content-Security-Policy for every page (ARCHITECTURE §12: "React escaping + CSP").
 *
 * connect-src is limited to our API, our WebSocket API and the Cognito endpoint Amplify
 * calls. Razorpay checkout origins are added in Phase 4.
 *
 * Known limitation: script-src allows 'unsafe-inline' because Next.js injects inline
 * bootstrap scripts into statically rendered pages. A nonce-based policy requires dynamic
 * rendering of every page; it is planned with the Phase 10 hardening.
 */
export interface CspOptions {
  apiUrl?: string | undefined;
  wsUrl?: string | undefined;
  region: string;
  /** `next dev` needs eval (React Refresh) and a ws: connection for hot reload. */
  dev: boolean;
}

function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function buildCsp({ apiUrl, wsUrl, region, dev }: CspOptions): string {
  const connect = [
    "'self'",
    originOf(apiUrl),
    originOf(wsUrl),
    `https://cognito-idp.${region}.amazonaws.com`,
    ...(dev ? ['ws:'] : []),
  ].filter((value): value is string => value !== null);

  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'connect-src': [...new Set(connect)],
    'frame-ancestors': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'object-src': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}
