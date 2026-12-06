import type { PostConfirmationTriggerEvent } from 'aws-lambda';
import { z } from 'zod';
import { emailSchema, personNameSchema, phoneSchema, userIdSchema } from '@medicare/shared';
import { AccountService } from '../domain/account-service.js';
import { CognitoIdentityProvider, type IdentityProvider } from '../integrations/cognito.js';
import { getCognitoClient, getDocumentClient } from '../lib/aws.js';
import { systemClock, type Clock } from '../lib/clock.js';
import { getDataConfig } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { AccountRepository, type AccountStore } from '../repositories/account-repository.js';

/**
 * Cognito PostConfirmation trigger (ARCHITECTURE §4): a self-signed-up user confirmed their
 * email → create the PATIENT account and add the PATIENT group (idempotent).
 *
 * Cognito also fires PostConfirmation after a forgotten-password reset
 * (PostConfirmation_ConfirmForgotPassword); that must not touch accounts or groups.
 */
const userAttributesSchema = z.object({
  sub: userIdSchema,
  email: emailSchema,
  name: personNameSchema,
  phone_number: phoneSchema.optional(),
});

export interface PostConfirmationDependencies {
  accounts: AccountStore;
  identity: IdentityProvider;
  clock?: Clock;
}

export type PostConfirmationHandler = (
  event: PostConfirmationTriggerEvent,
) => Promise<PostConfirmationTriggerEvent>;

export function createPostConfirmationHandler(
  deps: PostConfirmationDependencies,
): PostConfirmationHandler {
  const service = new AccountService(deps.accounts, deps.clock ?? systemClock, deps.identity);

  return async (event) => {
    if (event.triggerSource !== 'PostConfirmation_ConfirmSignUp') return event;

    const parsed = userAttributesSchema.safeParse(event.request.userAttributes);
    if (!parsed.success) {
      // Field paths only — attribute values (email, phone) are never logged.
      logger.error('Sign-up attributes invalid', {
        fields: parsed.error.issues.map((issue) => issue.path.join('.')),
      });
      throw new Error('Invalid sign-up attributes');
    }

    const attrs = parsed.data;
    const account = await service.onSignUpConfirmed({
      userPoolId: event.userPoolId,
      username: event.userName,
      userId: attrs.sub,
      email: attrs.email,
      name: attrs.name,
      phone: attrs.phone_number,
    });
    logger.info('Sign-up confirmed', { userId: account.userId, role: account.role });
    // Cognito requires the event to be returned unchanged.
    return event;
  };
}

let production: PostConfirmationHandler | undefined;

export const handler: PostConfirmationHandler = (event) => {
  production ??= (() => {
    const config = getDataConfig();
    return createPostConfirmationHandler({
      accounts: new AccountRepository(getDocumentClient(config.region), config.tableName),
      identity: new CognitoIdentityProvider(getCognitoClient(config.region)),
    });
  })();
  return production(event);
};
