import type { NextConfig } from 'next';
import { buildCsp } from './src/lib/csp';
import { DEFAULT_REGION, regionFromUserPoolId } from './src/lib/region';

/**
 * Security headers for every route (ARCHITECTURE §11–12). The CSP is derived from the
 * public API/WebSocket/Cognito configuration; see src/lib/csp.ts for its scope and limits.
 */
const csp = buildCsp({
  apiUrl: process.env.NEXT_PUBLIC_API_URL,
  wsUrl: process.env.NEXT_PUBLIC_WS_URL,
  // Taken from the pool id first: a mismatched region would make the CSP block sign-in.
  region:
    regionFromUserPoolId(process.env.NEXT_PUBLIC_USER_POOL_ID) ??
    process.env.NEXT_PUBLIC_AWS_REGION ??
    DEFAULT_REGION,
  dev: process.env.NODE_ENV !== 'production',
});

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  headers() {
    return Promise.resolve([{ source: '/:path*', headers: securityHeaders }]);
  },
};

export default nextConfig;
