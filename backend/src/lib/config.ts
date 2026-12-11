import { z } from 'zod';

/**
 * Runtime configuration from environment variables (set by SAM parameters).
 * Validated once at cold start so a misconfigured function fails fast.
 * Secrets are NOT configuration: they come from Secrets Manager.
 *
 * Two shapes:
 * - DataConfig: what every function that touches the table needs (incl. the Cognito
 *   PostConfirmation trigger, which must NOT depend on the app client id — that would be a
 *   circular dependency in the SAM template: client → pool → trigger → client).
 * - AppConfig: DataConfig + HTTP API settings for API Gateway handlers.
 */
const DEPLOYED_STAGES = new Set(['dev', 'demo']);

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value ? value : undefined));

const dataShape = {
  STAGE: z.enum(['local', 'test', 'dev', 'demo']).default('local'),
  AWS_REGION: z.string().min(1).default('ap-southeast-2'),
  TABLE_NAME: optionalString,
};

// Deployed stages must name their table explicitly (no silent fallback to a local name).
const tableRequiredWhenDeployed = (env: { STAGE: string; TABLE_NAME: string | undefined }) =>
  !DEPLOYED_STAGES.has(env.STAGE) || env.TABLE_NAME !== undefined;
const TABLE_REQUIRED = { path: ['TABLE_NAME'], error: 'Required in deployed stages' };

const dataEnvSchema = z.object(dataShape).refine(tableRequiredWhenDeployed, TABLE_REQUIRED);

const appEnvSchema = z
  .object({
    ...dataShape,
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
    COGNITO_USER_POOL_CLIENT_ID: optionalString,
    COGNITO_USER_POOL_ID: optionalString,
    BOOKING_LEAD_MINUTES: z.coerce.number().int().min(0).default(60),
    HOLD_MINUTES: z.coerce.number().int().min(1).default(10),
    MAX_BODY_BYTES: z.coerce.number().int().min(1024).max(1_048_576).default(65_536),
  })
  .refine(tableRequiredWhenDeployed, TABLE_REQUIRED)
  // Deployed stages must verify the token audience; only local/test may run without it.
  .refine(
    (env) => !DEPLOYED_STAGES.has(env.STAGE) || env.COGNITO_USER_POOL_CLIENT_ID !== undefined,
    { path: ['COGNITO_USER_POOL_CLIENT_ID'], error: 'Required in deployed stages' },
  );

export type Stage = 'local' | 'test' | 'dev' | 'demo';

export interface DataConfig {
  stage: Stage;
  region: string;
  /** DynamoDB single table (DATABASE.md §2). */
  tableName: string;
}

export interface AppConfig extends DataConfig {
  appVersion: string;
  allowedOrigins: string[];
  /** When set, the ID token `aud` claim must equal this value. */
  userPoolClientId: string | undefined;
  /** Only set for Lambdas that call the Cognito admin API (complete-sign-up). */
  userPoolId: string | undefined;
  bookingLeadMinutes: number;
  holdMinutes: number;
  maxBodyBytes: number;
}

function parseOrThrow<S extends z.ZodType>(schema: S, env: NodeJS.ProcessEnv): z.output<S> {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Field names only — never echo values (they could be secrets).
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Invalid backend configuration: ${fields.join(', ')}`);
  }
  return result.data;
}

const tableNameFor = (stage: Stage, tableName: string | undefined) =>
  tableName ?? `careloop-${stage}`;

export function loadDataConfig(env: NodeJS.ProcessEnv = process.env): DataConfig {
  const e = parseOrThrow(dataEnvSchema, env);
  return { stage: e.STAGE, region: e.AWS_REGION, tableName: tableNameFor(e.STAGE, e.TABLE_NAME) };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const e = parseOrThrow(appEnvSchema, env);
  return {
    stage: e.STAGE,
    region: e.AWS_REGION,
    tableName: tableNameFor(e.STAGE, e.TABLE_NAME),
    appVersion: e.APP_VERSION,
    allowedOrigins: e.ALLOWED_ORIGINS,
    userPoolClientId: e.COGNITO_USER_POOL_CLIENT_ID,
    userPoolId: e.COGNITO_USER_POOL_ID,
    bookingLeadMinutes: e.BOOKING_LEAD_MINUTES,
    holdMinutes: e.HOLD_MINUTES,
    maxBodyBytes: e.MAX_BODY_BYTES,
  };
}

let cachedApp: AppConfig | undefined;
let cachedData: DataConfig | undefined;

/** Cached per Lambda container. */
export function getConfig(): AppConfig {
  cachedApp ??= loadConfig();
  return cachedApp;
}

export function getDataConfig(): DataConfig {
  cachedData ??= loadDataConfig();
  return cachedData;
}
