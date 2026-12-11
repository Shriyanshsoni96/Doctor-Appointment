import { z } from 'zod';
import { DEFAULT_REGION, regionFromUserPoolId } from './region';

/**
 * Public, browser-visible configuration (NEXT_PUBLIC_*). Never put secrets here.
 * Next.js inlines these at build time, so each variable must be referenced literally.
 */
const schema = z.object({
  apiUrl: z.url(),
  region: z.string().min(1),
  userPoolId: z.string().regex(/^[\w-]+_[0-9a-zA-Z]+$/),
  userPoolClientId: z.string().min(1),
});

export type PublicConfig = z.infer<typeof schema>;

export function readPublicConfig(
  env: Record<string, string | undefined> = {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_AWS_REGION: process.env.NEXT_PUBLIC_AWS_REGION,
    NEXT_PUBLIC_USER_POOL_ID: process.env.NEXT_PUBLIC_USER_POOL_ID,
    NEXT_PUBLIC_USER_POOL_CLIENT_ID: process.env.NEXT_PUBLIC_USER_POOL_CLIENT_ID,
  },
): PublicConfig | null {
  const result = schema.safeParse({
    apiUrl: env.NEXT_PUBLIC_API_URL,
    region:
      regionFromUserPoolId(env.NEXT_PUBLIC_USER_POOL_ID) ??
      env.NEXT_PUBLIC_AWS_REGION ??
      DEFAULT_REGION,
    userPoolId: env.NEXT_PUBLIC_USER_POOL_ID,
    userPoolClientId: env.NEXT_PUBLIC_USER_POOL_CLIENT_ID,
  });
  return result.success ? result.data : null;
}
