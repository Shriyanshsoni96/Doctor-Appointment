import { DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ADMIN_SUB,
  DOCTOR_SUB,
  PATIENT_SUB,
  apiEvent,
  idTokenClaims,
  lambdaContext,
} from '../../test-utils/events.js';
import { fixedClock } from '../lib/clock.js';
import { AccountRepository } from '../repositories/account-repository.js';
import { createUsersHandler, handler as lambdaEntry } from './users.js';

const NOW = '2026-12-06T10:00:00.000Z';
const ddb = mockClient(DynamoDBDocumentClient);
const client = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-southeast-2' }));

function storedAccount(userId: string, role: string, overrides: Record<string, unknown> = {}) {
  return {
    PK: `USER#${userId}`,
    SK: 'ACCOUNT',
    GSI1PK: 'EMAIL#user@example.com',
    GSI1SK: 'ACCOUNT',
    GSI3PK: `ROLE#${role}`,
    GSI3SK: `riya shah#${userId}`,
    entityType: 'ACCOUNT',
    userId,
    role,
    status: 'ACTIVE',
    email: 'user@example.com',
    name: 'Riya Shah',
    nameLower: 'riya shah',
    unreadNotifications: 2,
    version: 3,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

const handler = createUsersHandler({
  accounts: new AccountRepository(client, 'careloop-test'),
  clock: fixedClock(NOW),
});

const getMe = (sub: string, groups: string) =>
  apiEvent({ httpMethod: 'GET', resource: '/me', path: '/me', claims: idTokenClaims(sub, groups) });

const patchMe = (body: unknown, sub = PATIENT_SUB, groups = 'PATIENT') =>
  apiEvent({
    httpMethod: 'PATCH',
    resource: '/me',
    path: '/me',
    claims: idTokenClaims(sub, groups),
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

interface ResponseBody {
  data?: unknown;
  error?: { code: string; details?: unknown };
}
const parse = (body: string) => JSON.parse(body) as ResponseBody;

beforeEach(() => ddb.reset());

describe('GET /me', () => {
  it.each([
    [PATIENT_SUB, 'PATIENT'],
    [DOCTOR_SUB, 'DOCTOR'],
    [ADMIN_SUB, 'ADMIN'],
  ])('returns the caller’s own account as an allow-listed DTO (%s %s)', async (sub, role) => {
    ddb.on(GetCommand).resolves({ Item: storedAccount(sub, role) });
    const result = await handler(getMe(sub, role), lambdaContext);

    expect(result.statusCode).toBe(200);
    expect(parse(result.body)).toEqual({
      data: {
        account: {
          id: sub,
          role,
          status: 'ACTIVE',
          email: 'user@example.com',
          name: 'Riya Shah',
          unreadNotifications: 2,
          version: 3,
          createdAt: NOW,
          updatedAt: NOW,
        },
      },
    });
    // Internal attributes never leak.
    expect(result.body).not.toMatch(/PK|GSI|nameLower|entityType/);
    // Reads use the caller id from the token — and only that key.
    for (const call of ddb.commandCalls(GetCommand)) {
      expect(call.args[0].input).toEqual({
        TableName: 'careloop-test',
        Key: { PK: `USER#${sub}`, SK: 'ACCOUNT' },
        ConsistentRead: true,
      });
    }
  });

  it('401 without verified claims — no database access', async () => {
    const result = await handler(
      apiEvent({ httpMethod: 'GET', resource: '/me', claims: null }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(401);
    expect(ddb.calls()).toHaveLength(0);
  });

  it('403 ACCOUNT_DISABLED for a disabled account (token still valid)', async () => {
    ddb
      .on(GetCommand)
      .resolves({ Item: storedAccount(PATIENT_SUB, 'PATIENT', { status: 'DISABLED' }) });
    const result = await handler(getMe(PATIENT_SUB, 'PATIENT'), lambdaContext);
    expect(result.statusCode).toBe(403);
    expect(parse(result.body).error?.code).toBe('ACCOUNT_DISABLED');
  });

  it('403 when the token group does not match the stored role', async () => {
    ddb.on(GetCommand).resolves({ Item: storedAccount(PATIENT_SUB, 'PATIENT') });
    const result = await handler(getMe(PATIENT_SUB, 'ADMIN'), lambdaContext);
    expect(result.statusCode).toBe(403);
    expect(parse(result.body).error?.code).toBe('ACCOUNT_DISABLED');
  });

  it('403 when the account record does not exist', async () => {
    ddb.on(GetCommand).resolves({});
    expect((await handler(getMe(PATIENT_SUB, 'PATIENT'), lambdaContext)).statusCode).toBe(403);
  });

  it('403 FORBIDDEN for a token with several role groups', async () => {
    const result = await handler(getMe(PATIENT_SUB, 'PATIENT,ADMIN'), lambdaContext);
    expect(result.statusCode).toBe(403);
    expect(ddb.calls()).toHaveLength(0);
  });
});

describe('PATCH /me', () => {
  beforeEach(() => {
    ddb.on(GetCommand).resolves({ Item: storedAccount(PATIENT_SUB, 'PATIENT') });
  });

  it('updates own fields in one transaction and returns the new version', async () => {
    ddb.on(TransactWriteCommand).resolves({});
    const result = await handler(
      patchMe({ phone: '+919812345678', gender: 'FEMALE', expectedVersion: 3 }),
      lambdaContext,
    );

    expect(result.statusCode).toBe(200);
    expect(parse(result.body).data).toMatchObject({
      id: PATIENT_SUB,
      phone: '+919812345678',
      gender: 'FEMALE',
      version: 4,
      updatedAt: NOW,
    });

    const items = ddb.commandCalls(TransactWriteCommand)[0]?.args[0].input.TransactItems ?? [];
    expect(items.map((i) => Object.keys(i)[0])).toEqual(['Update', 'Put', 'Put']);
    expect(items[0]?.Update).toMatchObject({
      Key: { PK: `USER#${PATIENT_SUB}`, SK: 'ACCOUNT' },
      ConditionExpression: 'attribute_exists(PK) AND #version = :expected',
      ExpressionAttributeValues: { ':expected': 3, ':next': 4 },
    });
    expect(items[1]?.Put?.Item).toMatchObject({
      action: 'ACCOUNT_UPDATED',
      actorId: PATIENT_SUB,
      actorRole: 'PATIENT',
      requestId: 'lambda-request-id',
      sourceIp: '203.0.113.10',
      fields: ['phone', 'gender'],
    });
    expect(items[2]?.Put?.Item).toMatchObject({ PK: `FEED#${PATIENT_SUB}`, changedVersion: 4 });
  });

  it.each([
    ['unknown field (role escalation attempt)', { role: 'ADMIN', expectedVersion: 3 }],
    ['status change attempt', { status: 'ACTIVE', name: 'Ok Name', expectedVersion: 3 }],
    ['missing expectedVersion', { name: 'Riya' }],
    ['no field to update', { expectedVersion: 3 }],
    ['invalid phone', { phone: '98123', expectedVersion: 3 }],
    ['name too short', { name: 'R', expectedVersion: 3 }],
    ['clearing the required name', { name: null, expectedVersion: 3 }],
    ['invalid date', { dateOfBirth: '2026-13-40', expectedVersion: 3 }],
    ['date of birth in the future', { dateOfBirth: '2099-01-01', expectedVersion: 3 }],
    ['date of birth before 1900', { dateOfBirth: '1899-12-31', expectedVersion: 3 }],
  ])('400 VALIDATION_ERROR — %s — and nothing is written', async (_label, body) => {
    const result = await handler(patchMe(body), lambdaContext);
    expect(result.statusCode).toBe(400);
    expect(parse(result.body).error?.code).toBe('VALIDATION_ERROR');
    expect(ddb.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });

  it('null clears an optional field and the response no longer contains it', async () => {
    ddb.on(GetCommand).resolves({
      Item: storedAccount(PATIENT_SUB, 'PATIENT', { phone: '+919812345678', gender: 'FEMALE' }),
    });
    ddb.on(TransactWriteCommand).resolves({});
    const result = await handler(patchMe({ phone: null, expectedVersion: 3 }), lambdaContext);
    expect(result.statusCode).toBe(200);
    expect(parse(result.body).data).toMatchObject({ gender: 'FEMALE', version: 4 });
    expect(parse(result.body).data).not.toHaveProperty('phone');
  });

  it('400 for malformed JSON', async () => {
    const result = await handler(patchMe('{not json'), lambdaContext);
    expect(result.statusCode).toBe(400);
  });

  it('409 VERSION_CONFLICT with the server copy for a stale expectedVersion', async () => {
    const result = await handler(patchMe({ gender: 'MALE', expectedVersion: 2 }), lambdaContext);
    expect(result.statusCode).toBe(409);
    expect(parse(result.body).error).toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { current: { id: PATIENT_SUB, version: 3 } },
    });
    expect(ddb.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });

  it('409 VERSION_CONFLICT when DynamoDB rejects the version condition (race)', async () => {
    ddb.on(TransactWriteCommand).rejects(
      new TransactionCanceledException({
        message: 'cancelled',
        $metadata: {},
        CancellationReasons: [
          { Code: 'ConditionalCheckFailed' },
          { Code: 'None' },
          { Code: 'None' },
        ],
      }),
    );
    const result = await handler(patchMe({ gender: 'MALE', expectedVersion: 3 }), lambdaContext);
    expect(result.statusCode).toBe(409);
  });

  it('500 with a generic message when DynamoDB fails unexpectedly', async () => {
    ddb.on(TransactWriteCommand).rejects(new Error('internal detail'));
    const result = await handler(patchMe({ gender: 'MALE', expectedVersion: 3 }), lambdaContext);
    expect(result.statusCode).toBe(500);
    expect(result.body).not.toContain('internal detail');
  });
});

describe('router', () => {
  it('answers CORS preflight for an allowed origin without auth or database access', async () => {
    const result = await handler(
      apiEvent({
        httpMethod: 'OPTIONS',
        resource: '/me',
        headers: { origin: 'http://localhost:3000' },
      }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(204);
    expect(result.headers).toMatchObject({
      'Access-Control-Allow-Origin': 'http://localhost:3000',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key',
      Vary: 'Origin',
    });
    expect(ddb.calls()).toHaveLength(0);
  });

  it('gives a disallowed origin no CORS permission', async () => {
    const result = await handler(
      apiEvent({
        httpMethod: 'OPTIONS',
        resource: '/me',
        headers: { Origin: 'https://evil.example' },
      }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(204);
    expect(result.headers).not.toHaveProperty('Access-Control-Allow-Origin');
    expect(result.headers).not.toHaveProperty('Access-Control-Allow-Methods');
  });

  it('404 for a route this Lambda does not serve', async () => {
    const result = await handler(
      apiEvent({
        httpMethod: 'DELETE',
        resource: '/me',
        claims: idTokenClaims(PATIENT_SUB, 'PATIENT'),
      }),
      lambdaContext,
    );
    expect(result.statusCode).toBe(404);
    expect(ddb.calls()).toHaveLength(0);
  });
});

describe('Lambda entry point', () => {
  it('wires the real repository from configuration (table careloop-{stage})', async () => {
    ddb.on(GetCommand).resolves({
      Item: storedAccount(PATIENT_SUB, 'PATIENT', {
        dateOfBirth: '1990-05-01',
        phone: '+919812345678',
      }),
    });
    const result = await lambdaEntry(getMe(PATIENT_SUB, 'PATIENT'), lambdaContext);
    expect(result.statusCode).toBe(200);
    expect((JSON.parse(result.body) as { data: { account: unknown } }).data.account).toMatchObject({
      dateOfBirth: '1990-05-01',
      phone: '+919812345678',
    });
    expect(ddb.commandCalls(GetCommand)[0]?.args[0].input.TableName).toBe('careloop-local');
  });
});
