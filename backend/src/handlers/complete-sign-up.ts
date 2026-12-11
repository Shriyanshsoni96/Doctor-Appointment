import { completeSignUpRequestSchema } from '@careloop/shared';
import { AccountService } from '../domain/account-service.js';
import { toAccountDto } from '../dto/account.js';
import { CognitoIdentityProvider, type IdentityProvider } from '../integrations/cognito.js';
import { unauthenticated } from '../lib/app-error.js';
import { getCognitoClient, getDocumentClient } from '../lib/aws.js';
import { systemClock, type Clock } from '../lib/clock.js';
import { getConfig } from '../lib/config.js';
import { createHandler, type LambdaHandler } from '../middleware/handler.js';
import { createRouter } from '../middleware/router.js';
import { parseJsonBody } from '../middleware/validation.js';
import { AccountRepository, type AccountStore } from '../repositories/account-repository.js';

/**
 * `complete-sign-up` Lambda — POST /me/complete-sign-up (API_SPEC §4.1).
 * Separate from `users` so that only this function holds the Cognito admin permissions.
 */
export interface CompleteSignUpDependencies {
  accounts: AccountStore;
  identity: IdentityProvider;
  userPoolId: string;
  clock?: Clock;
}

export function createCompleteSignUpHandler(deps: CompleteSignUpDependencies): LambdaHandler {
  const clock = deps.clock ?? systemClock;
  const service = new AccountService(deps.accounts, clock, deps.identity);

  return createRouter({
    'POST /me/complete-sign-up': createHandler(
      {
        access: 'identity',
        handle: async ({ event, identity, config, requestId }) => {
          if (!identity.username) throw unauthenticated('Token has no username');
          const corrections = event.body
            ? parseJsonBody(event, completeSignUpRequestSchema, config.maxBodyBytes)
            : {};
          const account = await service.completeSignUp(
            { userPoolId: deps.userPoolId, username: identity.username, userId: identity.userId },
            corrections,
            { requestId, sourceIp: event.requestContext.identity.sourceIp },
          );
          return { data: toAccountDto(account) };
        },
      },
      { clock },
    ),
  });
}

let production: LambdaHandler | undefined;

export const handler: LambdaHandler = (event, context) => {
  production ??= (() => {
    const config = getConfig();
    if (!config.userPoolId) {
      throw new Error('Invalid backend configuration: COGNITO_USER_POOL_ID');
    }
    return createCompleteSignUpHandler({
      accounts: new AccountRepository(getDocumentClient(config.region), config.tableName),
      identity: new CognitoIdentityProvider(getCognitoClient(config.region)),
      userPoolId: config.userPoolId,
    });
  })();
  return production(event, context);
};
