import { describe, expect, it, vi } from 'vitest';
import { fixedClock } from '../lib/clock.js';
import { loadConfig } from '../lib/config.js';
import { notFound } from '../lib/app-error.js';
import {
  apiEvent,
  DOCTOR_SUB,
  idTokenClaims,
  lambdaContext,
  PATIENT_SUB,
} from '../../test-utils/events.js';
import type { AccountStatusLookup, VerifiedIdentity } from './auth.js';
import { createHandler } from './handler.js';
import { assertOwnership } from './rbac.js';

const config = loadConfig({
  STAGE: 'test',
  ALLOWED_ORIGINS: 'https://app.example',
  COGNITO_USER_POOL_CLIENT_ID: 'test-client-id',
});
const deps = { config, clock: fixedClock('2026-12-06T10:00:00Z') };

const activeAccounts: AccountStatusLookup = {
  getAccountStatus: (userId) =>
    Promise.resolve(
      userId === PATIENT_SUB
        ? { status: 'ACTIVE', role: 'PATIENT' }
        : userId === DOCTOR_SUB
          ? { status: 'ACTIVE', role: 'DOCTOR' }
          : null,
    ),
};

function parse(body: string): Record<string, unknown> {
  return JSON.parse(body) as Record<string, unknown>;
}

describe('createHandler — public routes', () => {
  it('wraps data in { data } with security headers', async () => {
    const handler = createHandler(
      { access: 'public', handle: () => Promise.resolve({ data: { ok: true } }) },
      deps,
    );
    const result = await handler(apiEvent(), lambdaContext);
    expect(result.statusCode).toBe(200);
    expect(parse(result.body)).toEqual({ data: { ok: true } });
    expect(result.headers).toMatchObject({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  it('returns an empty body when there is no data', async () => {
    const handler = createHandler(
      { access: 'public', handle: () => Promise.resolve({ status: 204 }) },
      deps,
    );
    const result = await handler(apiEvent(), lambdaContext);
    expect(result.statusCode).toBe(204);
    expect(result.body).toBe('');
  });

  it('adds CORS headers only for allowed origins', async () => {
    const handler = createHandler(
      { access: 'public', handle: () => Promise.resolve({ data: 1 }) },
      deps,
    );
    const allowed = await handler(
      apiEvent({ headers: { origin: 'https://app.example' } }),
      lambdaContext,
    );
    expect(allowed.headers?.['Access-Control-Allow-Origin']).toBe('https://app.example');

    const denied = await handler(
      apiEvent({ headers: { Origin: 'https://evil.example' } }),
      lambdaContext,
    );
    expect(denied.headers).not.toHaveProperty('Access-Control-Allow-Origin');
  });
});

describe('createHandler — identity routes (verified token, no role needed)', () => {
  const handle = vi.fn(({ identity }: { identity: VerifiedIdentity }) =>
    Promise.resolve({ data: identity }),
  );
  const identityOnly = createHandler({ access: 'identity', handle }, deps);

  it('accepts a token without any role group', async () => {
    const claims = idTokenClaims(PATIENT_SUB, '', { 'cognito:username': 'uname' });
    const result = await identityOnly(apiEvent({ claims }), lambdaContext);
    expect(result.statusCode).toBe(200);
    expect(parse(result.body)).toEqual({
      data: { userId: PATIENT_SUB, username: 'uname', email: 'user@example.com' },
    });
  });

  it.each([
    ['no token', null],
    ['an access token', idTokenClaims(PATIENT_SUB, '', { token_use: 'access' })],
    ['a token for another app', idTokenClaims(PATIENT_SUB, '', { aud: 'another-client' })],
    ['a malformed subject', idTokenClaims('nope', '')],
  ])('rejects %s with 401', async (_label, claims) => {
    handle.mockClear();
    const result = await identityOnly(apiEvent({ claims }), lambdaContext);
    expect(result.statusCode).toBe(401);
    expect(handle).not.toHaveBeenCalled();
  });
});

describe('createHandler — authenticated routes', () => {
  const handle = vi.fn(({ auth }: { auth: { userId: string; role: string } }) =>
    Promise.resolve({ data: { userId: auth.userId, role: auth.role } }),
  );
  const patientOnly = createHandler(
    { access: ['PATIENT'], accountLookup: activeAccounts, handle },
    deps,
  );

  it('passes the auth context to the handler', async () => {
    const result = await patientOnly(
      apiEvent({ claims: idTokenClaims(PATIENT_SUB, 'PATIENT') }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(200);
    expect(parse(result.body)).toEqual({ data: { userId: PATIENT_SUB, role: 'PATIENT' } });
  });

  it('returns 401 without claims and never calls the handler', async () => {
    handle.mockClear();
    const result = await patientOnly(apiEvent({ claims: null }), lambdaContext);
    expect(result.statusCode).toBe(401);
    expect(parse(result.body)).toMatchObject({
      error: { code: 'UNAUTHENTICATED', requestId: 'lambda-request-id' },
    });
    expect(handle).not.toHaveBeenCalled();
  });

  it('returns 403 for a signed-in user without a role', async () => {
    handle.mockClear();
    const result = await patientOnly(
      apiEvent({ claims: idTokenClaims(PATIENT_SUB, '') }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(403);
    expect(parse(result.body)).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(handle).not.toHaveBeenCalled();
  });

  it('returns 401 for a token issued to another app client', async () => {
    const claims = idTokenClaims(PATIENT_SUB, 'PATIENT', { aud: 'another-client' });
    const result = await patientOnly(apiEvent({ claims }), lambdaContext);
    expect(result.statusCode).toBe(401);
  });

  it('returns 403 FORBIDDEN for the wrong role', async () => {
    handle.mockClear();
    const result = await patientOnly(
      apiEvent({ claims: idTokenClaims(DOCTOR_SUB, 'DOCTOR') }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(403);
    expect(parse(result.body)).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(handle).not.toHaveBeenCalled();
  });

  it('returns 403 ACCOUNT_DISABLED for a disabled account with a still-valid token', async () => {
    const disabled = createHandler(
      {
        access: ['PATIENT'],
        accountLookup: {
          getAccountStatus: () =>
            Promise.resolve({ status: 'DISABLED' as const, role: 'PATIENT' as const }),
        },
        handle,
      },
      deps,
    );
    const result = await disabled(
      apiEvent({ claims: idTokenClaims(PATIENT_SUB, 'PATIENT') }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(403);
    expect(parse(result.body)).toMatchObject({ error: { code: 'ACCOUNT_DISABLED' } });
  });

  it('returns 404 when the ownership check fails inside the handler', async () => {
    const otherPatientsRecord = createHandler(
      {
        access: ['PATIENT', 'DOCTOR'],
        accountLookup: activeAccounts,
        handle: ({ auth }) => {
          const appointment = { patientId: '22222222-3333-4444-8555-666666666666' };
          assertOwnership(appointment.patientId === auth.userId, 'Appointment');
          return Promise.resolve({ data: appointment });
        },
      },
      deps,
    );
    const result = await otherPatientsRecord(
      apiEvent({ claims: idTokenClaims(PATIENT_SUB, 'PATIENT') }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(404);
  });

  it('maps thrown AppErrors and hides unexpected errors', async () => {
    const throwsNotFound = createHandler(
      { access: 'public', handle: () => Promise.reject(notFound('Doctor')) },
      deps,
    );
    expect((await throwsNotFound(apiEvent(), lambdaContext)).statusCode).toBe(404);

    const throwsBug = createHandler(
      { access: 'public', handle: () => Promise.reject(new Error('stack trace with secrets')) },
      deps,
    );
    const result = await throwsBug(apiEvent(), lambdaContext);
    expect(result.statusCode).toBe(500);
    expect(result.body).not.toContain('secrets');
  });

  it('falls back to the API Gateway request id', async () => {
    const result = await patientOnly(apiEvent({ claims: null }), { awsRequestId: '' });
    expect(parse(result.body)).toMatchObject({ error: { requestId: 'apigw-request-id' } });
  });
});
