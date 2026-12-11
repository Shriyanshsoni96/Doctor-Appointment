import {
  AdminAddUserToGroupCommand,
  AdminGetUserCommand,
  AdminListGroupsForUserCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResult } from 'aws-lambda';
import { readFileSync } from 'node:fs';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import { apiEvent, idTokenClaims, lambdaContext, PATIENT_SUB } from '../../test-utils/events.js';
import { CognitoIdentityProvider } from '../integrations/cognito.js';
import { fixedClock } from '../lib/clock.js';
import { getConfig } from '../lib/config.js';
import { AccountRepository } from '../repositories/account-repository.js';
import { createCompleteSignUpHandler, handler as lambdaEntry } from './complete-sign-up.js';

const ddb = mockClient(DynamoDBDocumentClient);
const cognito = mockClient(CognitoIdentityProviderClient);

const handler = createCompleteSignUpHandler({
  accounts: new AccountRepository(
    DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-southeast-2' })),
    'careloop-test',
  ),
  identity: new CognitoIdentityProvider(
    new CognitoIdentityProviderClient({ region: 'ap-southeast-2' }),
  ),
  userPoolId: 'ap-southeast-2_TestPool',
  clock: fixedClock('2026-12-10T10:00:00.000Z'),
});

/** A signed-in user without any role group: exactly what an unfinished sign-up looks like. */
const noRole = idTokenClaims(PATIENT_SUB, '', { 'cognito:username': 'uname' });

function request(body: unknown = null, claims: Record<string, string> | null = noRole) {
  return apiEvent({
    httpMethod: 'POST',
    resource: '/me/complete-sign-up',
    body: body === null ? null : JSON.stringify(body),
    claims,
  });
}

function mockUser(attributes: Record<string, string> = {}) {
  const all = {
    sub: PATIENT_SUB,
    email: 'riya@example.com',
    email_verified: 'true',
    name: 'Riya Shah',
    'custom:origin': 'SELF_SIGN_UP',
    ...attributes,
  };
  cognito.on(AdminGetUserCommand).resolves({
    Enabled: true,
    UserStatus: 'CONFIRMED',
    UserAttributes: Object.entries(all).map(([Name, Value]) => ({ Name, Value })),
  });
}

const errorOf = (result: APIGatewayProxyResult) =>
  (JSON.parse(result.body) as { error: { code: string; details?: { path: string }[] } }).error;

beforeEach(() => {
  ddb.reset();
  cognito.reset();
  ddb.on(GetCommand).resolves({});
  ddb.on(TransactWriteCommand).resolves({});
  cognito.on(AdminListGroupsForUserCommand).resolves({ Groups: [] });
  cognito.on(AdminAddUserToGroupCommand).resolves({});
  mockUser();
});

describe('POST /me/complete-sign-up', () => {
  it('creates the account (with audit + feed), adds PATIENT and returns the DTO', async () => {
    const result = await handler(request(), lambdaContext);
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body)).toMatchObject({
      data: { id: PATIENT_SUB, role: 'PATIENT', status: 'ACTIVE', name: 'Riya Shah' },
    });
    expect(result.body).not.toContain('origin');

    const items = ddb.commandCalls(TransactWriteCommand)[0]?.args[0].input.TransactItems ?? [];
    expect(items).toHaveLength(3);
    expect(items[1]?.Put?.Item).toMatchObject({
      action: 'ACCOUNT_CREATED',
      actorRole: 'SYSTEM',
      requestId: 'lambda-request-id',
      sourceIp: '203.0.113.10',
    });
    expect(
      cognito.commandCalls(AdminAddUserToGroupCommand).map((call) => call.args[0].input),
    ).toEqual([{ UserPoolId: 'ap-southeast-2_TestPool', Username: 'uname', GroupName: 'PATIENT' }]);
    // The endpoint reads the origin but never writes it.
    expect(cognito.commandCalls(AdminUpdateUserAttributesCommand)).toHaveLength(0);
  });

  it.each([
    ['no token', null],
    ['an access token', { ...noRole, token_use: 'access' }],
    ['a token without a username', idTokenClaims(PATIENT_SUB, '')],
  ])('401 for %s, without calling AWS', async (_label, claims) => {
    const result = await handler(request(null, claims), lambdaContext);
    expect(result.statusCode).toBe(401);
    expect(ddb.calls()).toHaveLength(0);
    expect(cognito.calls()).toHaveLength(0);
  });

  it('trusts Cognito, not the token: an origin claim has no effect', async () => {
    mockUser({ 'custom:origin': 'ADMIN_INVITE' });
    const claims = { ...noRole, 'custom:origin': 'SELF_SIGN_UP' };
    const result = await handler(request(null, claims), lambdaContext);
    expect(result.statusCode).toBe(403);
    expect(errorOf(result).code).toBe('FORBIDDEN');
    expect(ddb.commandCalls(TransactWriteCommand)).toHaveLength(0);
    expect(cognito.commandCalls(AdminAddUserToGroupCommand)).toHaveLength(0);
  });

  it.each([{ role: 'ADMIN' }, { origin: 'SELF_SIGN_UP' }, { userId: 'x' }, { phone: '123' }])(
    '400 for the body %j, without calling AWS',
    async (body) => {
      const result = await handler(request(body), lambdaContext);
      expect(result.statusCode).toBe(400);
      expect(cognito.calls()).toHaveLength(0);
    },
  );

  it('400 naming the field when the sign-up name cannot be stored; a correction fixes it', async () => {
    mockUser({ name: 'A' });
    const rejected = await handler(request(), lambdaContext);
    expect(rejected.statusCode).toBe(400);
    expect(errorOf(rejected).details).toMatchObject([{ path: 'name' }]);
    expect(cognito.commandCalls(AdminAddUserToGroupCommand)).toHaveLength(0);

    const result = await handler(request({ name: 'Asha Rao' }), lambdaContext);
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body)).toMatchObject({ data: { name: 'Asha Rao' } });
  });

  it('500 on a DynamoDB transaction conflict, and the retry succeeds', async () => {
    ddb
      .on(TransactWriteCommand)
      .rejectsOnce(
        new TransactionCanceledException({
          message: 'conflict',
          $metadata: {},
          CancellationReasons: [{ Code: 'TransactionConflict' }],
        }),
      )
      .resolves({});
    expect((await handler(request(), lambdaContext)).statusCode).toBe(500);
    expect(cognito.commandCalls(AdminAddUserToGroupCommand)).toHaveLength(0);
    expect((await handler(request(), lambdaContext)).statusCode).toBe(200);
  });
});

describe('infra/template.yaml', () => {
  it('gives the app client no read or write access to custom:origin', () => {
    const template = readFileSync(new URL('../../../infra/template.yaml', import.meta.url), 'utf8');
    // Both lists must exist: without them Cognito lets the client write every attribute.
    for (const list of ['ReadAttributes', 'WriteAttributes']) {
      const value = new RegExp(`^ +${list}: \\[(.*)\\]$`, 'm').exec(template)?.[1];
      expect(value).toContain('email');
      expect(value).not.toContain('origin');
    }
  });
});

describe('complete-sign-up Lambda entry point', () => {
  it('requires the user pool id, then wires the real clients from configuration', async () => {
    expect(() => lambdaEntry(request(), lambdaContext)).toThrow(/COGNITO_USER_POOL_ID/);
    getConfig().userPoolId = 'ap-southeast-2_Env';
    expect((await lambdaEntry(request(), lambdaContext)).statusCode).toBe(200);
    expect(cognito.commandCalls(AdminGetUserCommand)[0]?.args[0].input.UserPoolId).toBe(
      'ap-southeast-2_Env',
    );
  });
});
