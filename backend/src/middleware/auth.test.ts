import { describe, expect, it, vi } from 'vitest';
import type { AppError } from '../lib/app-error.js';
import { apiEvent, DOCTOR_SUB, idTokenClaims, PATIENT_SUB } from '../../test-utils/events.js';
import {
  assertActiveAccount,
  getAuthContext,
  parseGroupsClaim,
  type AccountStatusLookup,
  type AuthContext,
} from './auth.js';

function authError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    return error as AppError;
  }
  throw new Error('expected an error');
}

describe('parseGroupsClaim', () => {
  it.each([
    ['PATIENT', ['PATIENT']],
    ['ADMIN,DOCTOR', ['ADMIN', 'DOCTOR']],
    ['[ADMIN DOCTOR]', ['ADMIN', 'DOCTOR']],
    ['[PATIENT]', ['PATIENT']],
    ['', []],
  ])('parses %j', (raw, expected) => {
    expect(parseGroupsClaim(raw)).toEqual(expected);
  });

  it('accepts arrays and ignores non-strings', () => {
    expect(parseGroupsClaim(['DOCTOR', 3, ''])).toEqual(['DOCTOR']);
    expect(parseGroupsClaim(undefined)).toEqual([]);
    expect(parseGroupsClaim(42)).toEqual([]);
  });
});

describe('getAuthContext', () => {
  it('builds the context from verified authorizer claims', () => {
    const auth = getAuthContext(apiEvent({ claims: idTokenClaims(PATIENT_SUB, 'PATIENT') }));
    expect(auth).toEqual({ userId: PATIENT_SUB, role: 'PATIENT', email: 'user@example.com' });
  });

  it('rejects requests without authorizer claims (401)', () => {
    const error = authError(() => getAuthContext(apiEvent({ claims: null })));
    expect(error.code).toBe('UNAUTHENTICATED');
    expect(error.status).toBe(401);
  });

  it('rejects a missing or malformed subject', () => {
    const claims = idTokenClaims('not-a-uuid', 'PATIENT');
    expect(authError(() => getAuthContext(apiEvent({ claims }))).code).toBe('UNAUTHENTICATED');
  });

  it('rejects access tokens (token_use must be "id")', () => {
    const claims = idTokenClaims(PATIENT_SUB, 'PATIENT', { token_use: 'access' });
    expect(authError(() => getAuthContext(apiEvent({ claims }))).code).toBe('UNAUTHENTICATED');
  });

  it('checks the audience when configured', () => {
    const event = apiEvent({ claims: idTokenClaims(PATIENT_SUB, 'PATIENT') });
    expect(getAuthContext(event, { expectedAudience: 'test-client-id' }).role).toBe('PATIENT');
    expect(authError(() => getAuthContext(event, { expectedAudience: 'other-app' })).code).toBe(
      'UNAUTHENTICATED',
    );
  });

  it('rejects users with no role group (403)', () => {
    const error = authError(() =>
      getAuthContext(apiEvent({ claims: idTokenClaims(PATIENT_SUB, '') })),
    );
    expect(error.code).toBe('FORBIDDEN');
  });

  it('ignores unknown groups and rejects unknown-only groups', () => {
    const claims = idTokenClaims(PATIENT_SUB, 'beta-testers');
    expect(authError(() => getAuthContext(apiEvent({ claims }))).code).toBe('FORBIDDEN');
    const mixed = idTokenClaims(PATIENT_SUB, '[beta-testers PATIENT]');
    expect(getAuthContext(apiEvent({ claims: mixed })).role).toBe('PATIENT');
  });

  it('rejects users in more than one role group (no privilege ambiguity)', () => {
    const claims = idTokenClaims(DOCTOR_SUB, '[ADMIN DOCTOR]');
    expect(authError(() => getAuthContext(apiEvent({ claims }))).code).toBe('FORBIDDEN');
  });

  it('leaves email undefined when absent', () => {
    const claims = idTokenClaims(PATIENT_SUB, 'PATIENT');
    delete claims.email;
    expect(getAuthContext(apiEvent({ claims })).email).toBeUndefined();
  });
});

describe('assertActiveAccount', () => {
  const auth: AuthContext = { userId: PATIENT_SUB, role: 'PATIENT', email: undefined };
  const lookupReturning = (
    value: Awaited<ReturnType<AccountStatusLookup['getAccountStatus']>>,
  ) => ({
    getAccountStatus: vi.fn().mockResolvedValue(value),
  });

  it('passes for an active account with the same role', async () => {
    const lookup = lookupReturning({ status: 'ACTIVE', role: 'PATIENT' });
    await expect(assertActiveAccount(auth, lookup)).resolves.toBeUndefined();
    expect(lookup.getAccountStatus).toHaveBeenCalledWith(PATIENT_SUB);
  });

  it.each([
    ['disabled account', { status: 'DISABLED' as const, role: 'PATIENT' as const }],
    ['missing account', null],
    ['role mismatch', { status: 'ACTIVE' as const, role: 'ADMIN' as const }],
  ])('rejects a %s with ACCOUNT_DISABLED (403)', async (_label, value) => {
    await expect(assertActiveAccount(auth, lookupReturning(value))).rejects.toMatchObject({
      code: 'ACCOUNT_DISABLED',
      status: 403,
    });
  });
});
