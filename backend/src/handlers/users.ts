import { ROLES, updateMeRequestSchema } from '@careloop/shared';
import { AccountService } from '../domain/account-service.js';
import { toAccountDto } from '../dto/account.js';
import { getDocumentClient } from '../lib/aws.js';
import { systemClock, type Clock } from '../lib/clock.js';
import { getConfig } from '../lib/config.js';
import { createHandler, type LambdaHandler } from '../middleware/handler.js';
import { createRouter } from '../middleware/router.js';
import { parseJsonBody } from '../middleware/validation.js';
import { AccountRepository, type AccountStore } from '../repositories/account-repository.js';

/**
 * `users` Lambda — GET /me, PATCH /me (API_SPEC §4.1).
 * Both routes: any role, own account only (the id comes from the verified token).
 */
export interface UsersDependencies {
  accounts: AccountStore;
  clock?: Clock;
}

export function createUsersHandler(deps: UsersDependencies): LambdaHandler {
  const clock = deps.clock ?? systemClock;
  const service = new AccountService(deps.accounts, clock);
  const common = { access: ROLES, accountLookup: deps.accounts } as const;

  return createRouter({
    'GET /me': createHandler(
      {
        ...common,
        handle: async ({ auth }) => ({
          // doctorProfile is added in Phase 2, when DOCTOR#/PUBLIC items exist.
          data: { account: toAccountDto(await service.getMe(auth)) },
        }),
      },
      { clock },
    ),

    'PATCH /me': createHandler(
      {
        ...common,
        handle: async ({ event, auth, config, requestId }) => {
          const body = parseJsonBody(event, updateMeRequestSchema, config.maxBodyBytes);
          const updated = await service.updateMe(auth, body, {
            requestId,
            sourceIp: event.requestContext.identity.sourceIp,
          });
          return { data: toAccountDto(updated) };
        },
      },
      { clock },
    ),
  });
}

let production: LambdaHandler | undefined;

/** Lambda entry point; dependencies are created once per container. */
export const handler: LambdaHandler = (event, context) => {
  production ??= (() => {
    const config = getConfig();
    return createUsersHandler({
      accounts: new AccountRepository(getDocumentClient(config.region), config.tableName),
    });
  })();
  return production(event, context);
};
