import { z } from 'zod';

/**
 * Runtime configuration from environment variables (set by SAM parameters).
 * Validated once at cold start so a misconfigured function fails fast.
 * Secrets are NOT configuration: they come from Secrets Manager (Phase 1+).
 */
const DEPLOYED_STAGES = new Set(['dev', 'demo']);

const envSchema = z
  .object({
    STAGE: z.enum(['local', 'test', 'dev', 'demo']).default('local'),
    AWS_REGION: z.string().min(1).default('ap-south-1'),
    APP_VERSION: z.string().min(1).default('0.1.0'),
    ALLOWED_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    COGNITO_USER_POOL_CLIENT_ID: z
      .string()
      .optional()
      .transform((value) => (value ? value : undefined)),
    BOOKING_LEAD_MINUTES: z.coerce.number().int().min(0).default(60),
    HOLD_MINUTES: z.coerce.number().int().min(1).default(10),
    MAX_BODY_BYTES: z.coerce.number().int().min(1024).max(1_048_576).default(65_536),
  })
  // Deployed stages must verify the token audience; only local/test may run without it.
  .refine((env) => !DEPLOYED_STAGES.has(env.STAGE) || env.COGNITO_USER_POOL_CLIENT_ID, {
    path: ['COGNITO_USER_POOL_CLIENT_ID'],
    error: 'Required in deployed stages',
  });

export interface AppConfig {
  stage: 'local' | 'test' | 'dev' | 'demo';
  region: string;
  appVersion: string;
  allowedOrigins: string[];
  /** When set, the ID token `aud` claim must equal this value. */
  userPoolClientId: string | undefined;
  bookingLeadMinutes: number;
  holdMinutes: number;
  maxBodyBytes: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Invalid backend configuration: ${fields}`);
  }
  const e = result.data;
  return {
    stage: e.STAGE,
    region: e.AWS_REGION,
    appVersion: e.APP_VERSION,
    allowedOrigins: e.ALLOWED_ORIGINS,
    userPoolClientId: e.COGNITO_USER_POOL_CLIENT_ID,
    bookingLeadMinutes: e.BOOKING_LEAD_MINUTES,
    holdMinutes: e.HOLD_MINUTES,
    maxBodyBytes: e.MAX_BODY_BYTES,
  };
}

let cached: AppConfig | undefined;

/** Cached per Lambda container. */
export function getConfig(): AppConfig {
  cached ??= loadConfig();
  return cached;
}
