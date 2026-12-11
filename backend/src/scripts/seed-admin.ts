import { parseArgs } from 'node:util';
import { z } from 'zod';
import { emailSchema, personNameSchema } from '@careloop/shared';
import { AccountService } from '../domain/account-service.js';
import { CognitoIdentityProvider } from '../integrations/cognito.js';
import { getCognitoClient, getDocumentClient } from '../lib/aws.js';
import { systemClock } from '../lib/clock.js';
import { AccountRepository } from '../repositories/account-repository.js';

/**
 * Creates the first ADMIN (ARCHITECTURE §4: admins are created only by this script).
 * Run by a developer with their own AWS profile — credentials are never stored in the repo:
 *
 *   npm run build -w @careloop/backend
 *   AWS_PROFILE=careloop-dev node backend/dist/scripts/seed-admin.mjs \
 *     --email admin@example.com --name "Platform Admin" \
 *     --user-pool-id ap-southeast-2_XXXX --table care-loop
 *
 * Idempotent: re-running for the same email changes nothing. Cognito emails a temporary
 * password (SES sandbox: the address must be verified in SES first).
 */
const argsSchema = z.object({
  email: emailSchema,
  name: personNameSchema,
  'user-pool-id': z.string().regex(/^[\w-]+_[0-9a-zA-Z]+$/, 'Expected a Cognito user pool id'),
  table: z.string().min(3),
  region: z.string().min(1).default('ap-southeast-2'),
});
export type SeedAdminArgs = z.infer<typeof argsSchema>;

export function parseSeedAdminArgs(argv: string[]): SeedAdminArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      'user-pool-id': { type: 'string' },
      table: { type: 'string' },
      region: { type: 'string' },
    },
    strict: true,
  });
  const result = argsSchema.safeParse(values);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => `--${issue.path.join('.')}`).join(', ');
    throw new Error(`Missing or invalid arguments: ${fields}`);
  }
  return result.data;
}

export async function seedAdmin(
  args: SeedAdminArgs,
  service: AccountService = new AccountService(
    new AccountRepository(getDocumentClient(args.region), args.table),
    systemClock,
    new CognitoIdentityProvider(getCognitoClient(args.region)),
  ),
): Promise<string> {
  const result = await service.seedAdmin({
    userPoolId: args['user-pool-id'],
    email: args.email,
    name: args.name,
  });
  return result.invited
    ? `Admin created (${result.userId}). A temporary password was emailed.`
    : `Admin already existed (${result.userId}); ensured ADMIN account and group.`;
}
