import type { APIGatewayProxyEvent } from 'aws-lambda';
import { isRole, userIdSchema, type AccountStatus, type Role } from '@careloop/shared';
import { AppError, forbidden, unauthenticated } from '../lib/app-error.js';

/**
 * Authentication context.
 *
 * Trust model (ARCHITECTURE.md §4.1):
 * 1. API Gateway's Cognito User Pool authorizer has ALREADY verified the ID token
 *    signature (JWKS), issuer and expiry before this Lambda runs. Requests without a
 *    valid token never reach us.
 * 2. Here we read only the verified claims from requestContext.authorizer.claims
 *    (never from headers or the body), and re-check what the authorizer doesn't:
 *    token type, audience (app client), and exactly one valid role group.
 * 3. assertActiveAccount() then checks DynamoDB so a disabled user is rejected even
 *    while their token is still valid (up to 60 minutes).
 */
export interface AuthContext {
  userId: string;
  role: Role;
  email: string | undefined;
}

/** A verified token holder whose role and account have NOT been checked. */
export interface VerifiedIdentity {
  userId: string;
  /** Cognito username, for admin API calls about this user. */
  username: string | undefined;
  email: string | undefined;
}

export interface AuthOptions {
  /** Cognito app client id; when set, the `aud` claim must match. */
  expectedAudience?: string | undefined;
}

/**
 * The REST API Cognito authorizer passes `cognito:groups` as a string. Depending on
 * the integration it looks like "PATIENT", "ADMIN,DOCTOR" or "[ADMIN DOCTOR]".
 * Arrays are accepted too (HTTP API / WebSocket authorizers, tests).
 */
export function parseGroupsClaim(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((group): group is string => typeof group === 'string' && group !== '');
  }
  if (typeof raw !== 'string') return [];
  return raw
    .trim()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .split(/[\s,]+/)
    .filter(Boolean);
}

type Claims = Record<string, unknown>;

function readClaims(event: Pick<APIGatewayProxyEvent, 'requestContext'>): Claims | undefined {
  const authorizer = event.requestContext.authorizer as { claims?: unknown } | null | undefined;
  const claims = authorizer?.claims;
  return typeof claims === 'object' && claims !== null ? (claims as Claims) : undefined;
}

function verifyClaims(
  event: Pick<APIGatewayProxyEvent, 'requestContext'>,
  options: AuthOptions,
): { claims: Claims; identity: VerifiedIdentity } {
  const claims = readClaims(event);
  if (!claims) throw unauthenticated();

  const sub = userIdSchema.safeParse(claims.sub);
  if (!sub.success) throw unauthenticated('Invalid token subject');

  // Only ID tokens carry the groups/email we rely on; reject access tokens explicitly.
  if (claims.token_use !== 'id') throw unauthenticated('An ID token is required');

  if (options.expectedAudience !== undefined && claims.aud !== options.expectedAudience) {
    throw unauthenticated('Token was issued for a different application');
  }

  const username = claims['cognito:username'];
  return {
    claims,
    identity: {
      userId: sub.data,
      username: typeof username === 'string' && username !== '' ? username : undefined,
      email: typeof claims.email === 'string' ? claims.email : undefined,
    },
  };
}

/** Token checks only. For `access: 'identity'` routes; everything else needs getAuthContext. */
export function getVerifiedIdentity(
  event: Pick<APIGatewayProxyEvent, 'requestContext'>,
  options: AuthOptions = {},
): VerifiedIdentity {
  return verifyClaims(event, options).identity;
}

export function getAuthContext(
  event: Pick<APIGatewayProxyEvent, 'requestContext'>,
  options: AuthOptions = {},
): AuthContext {
  const { claims, identity } = verifyClaims(event, options);

  // A user has exactly one role (PRD §3). Zero or several role groups = misconfiguration.
  const roles = parseGroupsClaim(claims['cognito:groups']).filter(isRole);
  const [role] = roles;
  if (roles.length !== 1 || role === undefined) {
    throw forbidden('Account has no valid role');
  }

  return { userId: identity.userId, role, email: identity.email };
}

/** Implemented by the accounts repository in Phase 1 (GetItem USER#{id} / ACCOUNT). */
export interface AccountStatusLookup {
  getAccountStatus(userId: string): Promise<{ status: AccountStatus; role: Role } | null>;
}

/**
 * Rejects requests from disabled accounts, accounts without a profile, and accounts
 * whose stored role differs from the token's group (e.g. a role changed after sign-in).
 */
export async function assertActiveAccount(
  auth: AuthContext,
  lookup: AccountStatusLookup,
): Promise<void> {
  const account = await lookup.getAccountStatus(auth.userId);
  if (account?.status !== 'ACTIVE') {
    throw new AppError('ACCOUNT_DISABLED', 'This account is disabled or does not exist');
  }
  if (account.role !== auth.role) {
    throw new AppError('ACCOUNT_DISABLED', 'Account role does not match the signed-in session');
  }
}
