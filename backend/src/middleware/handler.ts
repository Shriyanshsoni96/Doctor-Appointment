import type { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda';
import type { Role } from '@medicare/shared';
import type { Clock } from '../lib/clock.js';
import { systemClock } from '../lib/clock.js';
import { getConfig, type AppConfig } from '../lib/config.js';
import { corsHeaders, getHeader, jsonResponse } from '../lib/http.js';
import { logger } from '../lib/logger.js';
import {
  assertActiveAccount,
  getAuthContext,
  getVerifiedIdentity,
  type AccountStatusLookup,
  type AuthContext,
  type VerifiedIdentity,
} from './auth.js';
import { toErrorResult } from './error-handler.js';
import { requireRole } from './rbac.js';

/**
 * createHandler — the single wrapper every Lambda entry point uses.
 *
 * Order for authenticated routes:
 *   claims → AuthContext → role check → account ACTIVE + role match → handle() → { data }
 * Any thrown error becomes the uniform error body. Request bodies are never logged.
 */

export interface RouteResult<T> {
  /** Default 200. */
  status?: number;
  /** Wrapped as `{ data }`. Omit for an empty body (e.g. 204). */
  data?: T;
  headers?: Record<string, string>;
}

interface BaseRequest {
  event: APIGatewayProxyEvent;
  requestId: string;
  config: AppConfig;
  clock: Clock;
}

export type PublicRequest = BaseRequest;
export interface AuthenticatedRequest extends BaseRequest {
  auth: AuthContext;
}

export interface IdentityRequest extends BaseRequest {
  identity: VerifiedIdentity;
}

export interface PublicHandlerDefinition<T> {
  access: 'public';
  handle: (request: PublicRequest) => Promise<RouteResult<T>>;
}

/**
 * Authenticated routes MUST provide `accountLookup`, so the disabled-account check
 * cannot be forgotten — the type system enforces it.
 */
export interface AuthenticatedHandlerDefinition<T> {
  access: readonly Role[];
  accountLookup: AccountStatusLookup;
  handle: (request: AuthenticatedRequest) => Promise<RouteResult<T>>;
}

/**
 * Verified token, but NO role or account check: only for completing an unfinished sign-up, where
 * neither exists yet. The handler itself must decide what the user may do.
 */
export interface IdentityHandlerDefinition<T> {
  access: 'identity';
  handle: (request: IdentityRequest) => Promise<RouteResult<T>>;
}

export type HandlerDefinition<T> =
  PublicHandlerDefinition<T> | IdentityHandlerDefinition<T> | AuthenticatedHandlerDefinition<T>;

export interface HandlerDependencies {
  config?: AppConfig;
  clock?: Clock;
}

export type LambdaHandler = (
  event: APIGatewayProxyEvent,
  context: Pick<Context, 'awsRequestId'>,
) => Promise<APIGatewayProxyResult>;

// Overloads give `handle` the right request type (with or without `auth`) at call sites.
// A single union signature would lose that contextual typing, so the lint suggestion is
// intentionally disabled here.
export function createHandler<T>(
  definition: PublicHandlerDefinition<T>,
  dependencies?: HandlerDependencies,
): LambdaHandler;
export function createHandler<T>(
  // eslint-disable-next-line @typescript-eslint/unified-signatures
  definition: IdentityHandlerDefinition<T>,
  dependencies?: HandlerDependencies,
): LambdaHandler;
export function createHandler<T>(
  // eslint-disable-next-line @typescript-eslint/unified-signatures
  definition: AuthenticatedHandlerDefinition<T>,
  dependencies?: HandlerDependencies,
): LambdaHandler;
export function createHandler<T>(
  definition: HandlerDefinition<T>,
  dependencies: HandlerDependencies = {},
): LambdaHandler {
  return async (event, context) => {
    const startedAt = Date.now();
    const config = dependencies.config ?? getConfig();
    const clock = dependencies.clock ?? systemClock;
    const requestId = context.awsRequestId || event.requestContext.requestId;
    const headers = corsHeaders(getHeader(event.headers, 'Origin'), config.allowedOrigins);
    let userId: string | undefined;
    let result: APIGatewayProxyResult;

    try {
      let routeResult: RouteResult<T>;
      if (definition.access === 'public') {
        routeResult = await definition.handle({ event, requestId, config, clock });
      } else if (definition.access === 'identity') {
        const identity = getVerifiedIdentity(event, { expectedAudience: config.userPoolClientId });
        userId = identity.userId;
        routeResult = await definition.handle({ event, requestId, config, clock, identity });
      } else {
        const auth = getAuthContext(event, { expectedAudience: config.userPoolClientId });
        userId = auth.userId;
        requireRole(auth, definition.access);
        await assertActiveAccount(auth, definition.accountLookup);
        routeResult = await definition.handle({ event, requestId, config, clock, auth });
      }
      result = jsonResponse(
        routeResult.status ?? 200,
        routeResult.data === undefined ? undefined : { data: routeResult.data },
        { ...headers, ...routeResult.headers },
      );
    } catch (error) {
      result = toErrorResult(error, requestId, headers);
    }

    logger.info('Request completed', {
      requestId,
      route: `${event.httpMethod} ${event.resource}`,
      status: result.statusCode,
      userId,
      latencyMs: Date.now() - startedAt,
    });
    return result;
  };
}
