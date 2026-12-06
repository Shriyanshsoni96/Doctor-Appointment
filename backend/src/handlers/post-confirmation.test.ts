import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  CognitoIdentityProviderClient,
  UsernameExistsException,
} from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { PostConfirmationTriggerEvent } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import { PATIENT_SUB } from '../../test-utils/events.js';
import { CognitoIdentityProvider } from '../integrations/cognito.js';
import { getCognitoClient, getDocumentClient } from '../lib/aws.js';
import { fixedClock } from '../lib/clock.js';
import { AccountRepository } from '../repositories/account-repository.js';
import { createPostConfirmationHandler, handler as lambdaEntry } from './post-confirmation.js';

const NOW = '2026-12-06T10:00:00.000Z';
const ddb = mockClient(DynamoDBDocumentClient);
const cognito = mockClient(CognitoIdentityProviderClient);
const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-south-1' }));
const cognitoClient = new CognitoIdentityProviderClient({ region: 'ap-south-1' });

const handler = createPostConfirmationHandler({
  accounts: new AccountRepository(docClient, 'medicare-test'),
  identity: new CognitoIdentityProvider(cognitoClient),
  clock: fixedClock(NOW),
});

function triggerEvent(
  overrides: Partial<PostConfirmationTriggerEvent> = {},
  attributes: Record<string, string> = {},
): PostConfirmationTriggerEvent {
  return {
    version: '1',
    region: 'ap-south-1',
    userPoolId: 'ap-south-1_TestPool',
    userName: 'cognito-user-name',
    triggerSource: 'PostConfirmation_ConfirmSignUp',
    callerContext: { awsSdkVersion: '3', clientId: 'client' },
    request: {
      userAttributes: {
        sub: PATIENT_SUB,
        email: 'New.Patient@Example.com',
        email_verified: 'true',
        name: 'New Patient',
        phone_number: '+919812345678',
        ...attributes,
      },
    },
    response: {},
    ...overrides,
  };
}

beforeEach(() => {
  ddb.reset();
  cognito.reset();
});

describe('PostConfirmation trigger', () => {
  it('creates the PATIENT account (with audit + feed) and adds the PATIENT group', async () => {
    ddb.on(GetCommand).resolves({});
    ddb.on(TransactWriteCommand).resolves({});
    cognito.on(AdminAddUserToGroupCommand).resolves({});
    const event = triggerEvent();

    expect(await handler(event)).toBe(event);

    const items = ddb.commandCalls(TransactWriteCommand)[0]?.args[0].input.TransactItems ?? [];
    expect(items[0]?.Put).toMatchObject({
      ConditionExpression: 'attribute_not_exists(PK)',
      Item: {
        PK: `USER#${PATIENT_SUB}`,
        SK: 'ACCOUNT',
        role: 'PATIENT',
        status: 'ACTIVE',
        email: 'new.patient@example.com',
        GSI1PK: 'EMAIL#new.patient@example.com',
        GSI3PK: 'ROLE#PATIENT',
        version: 1,
      },
    });
    expect(items[1]?.Put?.Item).toMatchObject({ action: 'ACCOUNT_CREATED', actorRole: 'SYSTEM' });
    expect(items[2]?.Put?.Item).toMatchObject({ PK: `FEED#${PATIENT_SUB}` });

    expect(cognito.commandCalls(AdminAddUserToGroupCommand)[0]?.args[0].input).toEqual({
      UserPoolId: 'ap-south-1_TestPool',
      Username: 'cognito-user-name',
      GroupName: 'PATIENT',
    });
  });

  it('ignores the forgot-password confirmation (no account or group changes)', async () => {
    const event = triggerEvent({ triggerSource: 'PostConfirmation_ConfirmForgotPassword' });
    expect(await handler(event)).toBe(event);
    expect(ddb.calls()).toHaveLength(0);
    expect(cognito.calls()).toHaveLength(0);
  });

  it('does not add the PATIENT group to an existing admin-created doctor', async () => {
    ddb.on(GetCommand).resolves({
      Item: { userId: PATIENT_SUB, role: 'DOCTOR', status: 'ACTIVE', version: 2 },
    });
    await handler(triggerEvent());
    expect(ddb.commandCalls(TransactWriteCommand)).toHaveLength(0);
    expect(cognito.calls()).toHaveLength(0);
  });

  it('rejects invalid attributes without writing anything', async () => {
    await expect(handler(triggerEvent({}, { sub: 'not-a-uuid' }))).rejects.toThrow(
      'Invalid sign-up attributes',
    );
    expect(ddb.calls()).toHaveLength(0);
  });

  it('propagates a Cognito failure so the problem is visible (re-run repairs it)', async () => {
    ddb.on(GetCommand).resolves({});
    ddb.on(TransactWriteCommand).resolves({});
    cognito.on(AdminAddUserToGroupCommand).rejects(new Error('cognito down'));
    await expect(handler(triggerEvent())).rejects.toThrow('cognito down');
  });
});

describe('CognitoIdentityProvider.createOrGetUser', () => {
  const idp = new CognitoIdentityProvider(cognitoClient);

  it('invites a new user with a verified, lower-cased email', async () => {
    cognito.on(AdminCreateUserCommand).resolves({
      User: { Username: 'uname', Attributes: [{ Name: 'sub', Value: PATIENT_SUB }] },
    });
    expect(
      await idp.createOrGetUser('pool', { email: 'Admin@Example.com', name: 'Admin' }),
    ).toEqual({ username: 'uname', userId: PATIENT_SUB, created: true });
    expect(cognito.commandCalls(AdminCreateUserCommand)[0]?.args[0].input).toEqual({
      UserPoolId: 'pool',
      Username: 'admin@example.com',
      UserAttributes: [
        { Name: 'email', Value: 'admin@example.com' },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'name', Value: 'Admin' },
      ],
      DesiredDeliveryMediums: ['EMAIL'],
    });
  });

  it('returns the existing user when the email is already registered', async () => {
    cognito
      .on(AdminCreateUserCommand)
      .rejects(new UsernameExistsException({ message: 'exists', $metadata: {} }));
    cognito.on(AdminGetUserCommand).resolves({
      Username: 'uname',
      UserAttributes: [{ Name: 'sub', Value: PATIENT_SUB }],
    });
    expect(await idp.createOrGetUser('pool', { email: 'a@x.com', name: 'A' })).toEqual({
      username: 'uname',
      userId: PATIENT_SUB,
      created: false,
    });
  });

  it('falls back to the email as username and fails without a sub', async () => {
    cognito.on(AdminCreateUserCommand).resolves({ User: { Attributes: [] } });
    await expect(idp.createOrGetUser('pool', { email: 'a@x.com', name: 'A' })).rejects.toThrow(
      /no sub/,
    );
    cognito
      .on(AdminCreateUserCommand)
      .rejects(new UsernameExistsException({ message: 'exists', $metadata: {} }));
    cognito.on(AdminGetUserCommand).resolves({ UserAttributes: [{ Name: 'sub', Value: 'x' }] });
    expect((await idp.createOrGetUser('pool', { email: 'a@x.com', name: 'A' })).username).toBe(
      'a@x.com',
    );
  });

  it('re-throws other Cognito errors', async () => {
    cognito.on(AdminCreateUserCommand).rejects(new Error('denied'));
    await expect(idp.createOrGetUser('pool', { email: 'a@x.com', name: 'A' })).rejects.toThrow(
      'denied',
    );
  });
});

describe('AWS client factories', () => {
  it('reuse one client per container', () => {
    expect(getDocumentClient('ap-south-1')).toBe(getDocumentClient('ap-south-1'));
    expect(getCognitoClient('ap-south-1')).toBe(getCognitoClient('ap-south-1'));
  });
});

describe('PostConfirmation Lambda entry point', () => {
  it('wires the real repository and Cognito client from data configuration', async () => {
    ddb.on(GetCommand).resolves({});
    ddb.on(TransactWriteCommand).resolves({});
    cognito.on(AdminAddUserToGroupCommand).resolves({});
    await lambdaEntry(triggerEvent());
    expect(ddb.commandCalls(GetCommand)[0]?.args[0].input.TableName).toBe('medicare-local');
    expect(cognito.commandCalls(AdminAddUserToGroupCommand)).toHaveLength(1);
  });
});
