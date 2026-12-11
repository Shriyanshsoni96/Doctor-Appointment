import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  TransactionCanceledException,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import { PATIENT_SUB } from '../../test-utils/events.js';
import { AccountRepository, type AccountRecord } from './account-repository.js';
import { buildAuditItem, buildFeedItem, type WriteContext } from './audit-feed.js';
import { keys } from './keys.js';

const TABLE = 'careloop-test';
const AT = '2026-12-06T10:00:00.000Z';

const account: AccountRecord = {
  userId: PATIENT_SUB,
  role: 'PATIENT',
  status: 'ACTIVE',
  email: 'Riya@Example.com',
  name: 'Riya Shah',
  phone: '+919812345678',
  unreadNotifications: 0,
  version: 1,
  createdAt: AT,
  updatedAt: AT,
};

const ctx: WriteContext = {
  actorId: PATIENT_SUB,
  actorRole: 'PATIENT',
  at: AT,
  requestId: 'req-1',
  sourceIp: '203.0.113.7',
};

function sequentialIds() {
  let n = 0;
  return () => `ID${String(++n).padStart(3, '0')}`;
}

function cancelled(codes: string[]) {
  return new TransactionCanceledException({
    message: 'Transaction cancelled',
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });
}

describe('keys', () => {
  it('builds keys exactly as DATABASE.md §3', () => {
    expect(keys.account('u1')).toEqual({ PK: 'USER#u1', SK: 'ACCOUNT' });
    expect(keys.accountByEmail('A.B@X.com')).toEqual({
      GSI1PK: 'EMAIL#a.b@x.com',
      GSI1SK: 'ACCOUNT',
    });
    expect(keys.accountByRole('DOCTOR', 'anita rao', 'u1')).toEqual({
      GSI3PK: 'ROLE#DOCTOR',
      GSI3SK: 'anita rao#u1',
    });
    expect(keys.audit('2026-12-06T23:59:59.000Z', 'A1')).toEqual({
      PK: 'AUDIT#2026-12-06',
      SK: 'A1',
    });
    expect(keys.auditByActor('u1', 'A1')).toEqual({ GSI1PK: 'ACTOR#u1', GSI1SK: 'A1' });
    expect(keys.auditByEntity('ACCOUNT', 'u1', 'A1')).toEqual({
      GSI2PK: 'ENTITY#ACCOUNT#u1',
      GSI2SK: 'A1',
    });
    expect(keys.feed('u1', AT, 'F1')).toEqual({ PK: 'FEED#u1', SK: `${AT}#F1` });
  });

  it('rejects empty parts and the # separator so keys cannot be confused', () => {
    expect(() => keys.account('')).toThrow(/userId/);
    expect(() => keys.account('a#b')).toThrow(/userId/);
    expect(() => keys.accountByEmail('')).toThrow(/email/);
    expect(() => keys.feed('u1', AT, 'x#y')).toThrow(/feedId/);
  });

  it('allows # in an email (legal in local parts; matched exactly)', () => {
    expect(keys.accountByEmail('a#b@x.com').GSI1PK).toBe('EMAIL#a#b@x.com');
  });

  it('strips # from names in the role sort key', () => {
    expect(keys.accountByRole('PATIENT', 'a#b', 'u1').GSI3SK).toBe('ab#u1');
  });
});

describe('audit and feed items', () => {
  it('audit item: indexed by day, actor and entity; field names only; never expires', () => {
    const item = buildAuditItem(ctx, {
      auditId: 'A1',
      action: 'ACCOUNT_UPDATED',
      entityType: 'ACCOUNT',
      entityId: PATIENT_SUB,
      fields: ['phone'],
    });
    expect(item).toEqual({
      PK: 'AUDIT#2026-12-06',
      SK: 'A1',
      GSI1PK: `ACTOR#${PATIENT_SUB}`,
      GSI1SK: 'A1',
      GSI2PK: `ENTITY#ACCOUNT#${PATIENT_SUB}`,
      GSI2SK: 'A1',
      entityType: 'AUDIT',
      id: 'A1',
      at: AT,
      actorId: PATIENT_SUB,
      actorRole: 'PATIENT',
      action: 'ACCOUNT_UPDATED',
      targetType: 'ACCOUNT',
      targetId: PATIENT_SUB,
      fields: ['phone'],
      requestId: 'req-1',
      sourceIp: '203.0.113.7',
    });
    expect(item).not.toHaveProperty('ttl');
  });

  it('audit item omits an empty field list', () => {
    const item = buildAuditItem(ctx, {
      auditId: 'A1',
      action: 'ACCOUNT_CREATED',
      entityType: 'ACCOUNT',
      entityId: 'u1',
      fields: [],
    });
    expect(item.fields).toBeUndefined();
  });

  it('feed item: references the entity (no data) and expires after 30 days', () => {
    expect(
      buildFeedItem(ctx, {
        feedId: 'F1',
        userId: 'u1',
        changedType: 'ACCOUNT',
        changedId: 'u1',
        changedVersion: 2,
      }),
    ).toEqual({
      PK: 'FEED#u1',
      SK: `${AT}#F1`,
      entityType: 'FEED',
      changedType: 'ACCOUNT',
      changedId: 'u1',
      changedVersion: 2,
      op: 'UPSERT',
      ttl: Date.parse(AT) / 1000 + 30 * 24 * 60 * 60,
    });
  });
});

describe('AccountRepository', () => {
  const ddb = mockClient(DynamoDBDocumentClient);
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-southeast-2' }));
  let repo: AccountRepository;

  beforeEach(() => {
    ddb.reset();
    repo = new AccountRepository(client, TABLE, sequentialIds());
  });

  describe('getAccount (AP1)', () => {
    it('reads USER#{id}/ACCOUNT with a strongly consistent GetItem', async () => {
      ddb.on(GetCommand).resolves({
        Item: { PK: `USER#${PATIENT_SUB}`, SK: 'ACCOUNT', GSI1PK: 'x', ...account },
      });
      const result = await repo.getAccount(PATIENT_SUB);

      expect(ddb.commandCalls(GetCommand)[0]?.args[0].input).toEqual({
        TableName: TABLE,
        Key: { PK: `USER#${PATIENT_SUB}`, SK: 'ACCOUNT' },
        ConsistentRead: true,
      });
      expect(result).toEqual(account);
      expect(result).not.toHaveProperty('PK');
    });

    it('returns null when the account does not exist', async () => {
      ddb.on(GetCommand).resolves({});
      expect(await repo.getAccount(PATIENT_SUB)).toBeNull();
      expect(await repo.getAccountStatus(PATIENT_SUB)).toBeNull();
    });

    it('defaults a missing unread counter to 0', async () => {
      const withoutCounter: Record<string, unknown> = { ...account };
      delete withoutCounter.unreadNotifications;
      ddb.on(GetCommand).resolves({ Item: withoutCounter });
      expect((await repo.getAccount(PATIENT_SUB))?.unreadNotifications).toBe(0);
    });

    it('getAccountStatus returns only status and role (for the auth middleware)', async () => {
      ddb.on(GetCommand).resolves({ Item: { ...account, status: 'DISABLED' } });
      expect(await repo.getAccountStatus(PATIENT_SUB)).toEqual({
        status: 'DISABLED',
        role: 'PATIENT',
      });
    });
  });

  describe('createAccount', () => {
    it('puts account + audit + feed in ONE transaction, account only if absent', async () => {
      ddb.on(TransactWriteCommand).resolves({});
      expect(await repo.createAccount(account, { ...ctx, actorRole: 'SYSTEM' })).toBe('CREATED');

      const input = ddb.commandCalls(TransactWriteCommand)[0]?.args[0].input;
      const [accountPut, auditPut, feedPut, ...rest] = input?.TransactItems ?? [];
      expect(rest).toHaveLength(0);

      expect(accountPut?.Put).toEqual({
        TableName: TABLE,
        ConditionExpression: 'attribute_not_exists(PK)',
        Item: {
          PK: `USER#${PATIENT_SUB}`,
          SK: 'ACCOUNT',
          GSI1PK: 'EMAIL#riya@example.com',
          GSI1SK: 'ACCOUNT',
          GSI3PK: 'ROLE#PATIENT',
          GSI3SK: `riya shah#${PATIENT_SUB}`,
          entityType: 'ACCOUNT',
          userId: PATIENT_SUB,
          role: 'PATIENT',
          status: 'ACTIVE',
          email: 'riya@example.com',
          name: 'Riya Shah',
          nameLower: 'riya shah',
          phone: '+919812345678',
          dateOfBirth: undefined,
          gender: undefined,
          unreadNotifications: 0,
          version: 1,
          createdAt: AT,
          updatedAt: AT,
        },
      });
      expect(auditPut?.Put).toMatchObject({
        TableName: TABLE,
        ConditionExpression: 'attribute_not_exists(PK)',
        Item: {
          PK: 'AUDIT#2026-12-06',
          SK: 'ID001',
          action: 'ACCOUNT_CREATED',
          actorRole: 'SYSTEM',
        },
      });
      expect(feedPut?.Put).toMatchObject({
        TableName: TABLE,
        Item: { PK: `FEED#${PATIENT_SUB}`, SK: `${AT}#ID002`, changedVersion: 1 },
      });
    });

    it('returns EXISTS when the account condition fails (idempotent re-run)', async () => {
      ddb.on(TransactWriteCommand).rejects(cancelled(['ConditionalCheckFailed', 'None', 'None']));
      expect(await repo.createAccount(account, ctx)).toBe('EXISTS');
    });

    it('re-throws when a different item caused the cancellation', async () => {
      ddb.on(TransactWriteCommand).rejects(cancelled(['None', 'ConditionalCheckFailed', 'None']));
      await expect(repo.createAccount(account, ctx)).rejects.toBeInstanceOf(
        TransactionCanceledException,
      );
    });

    it('re-throws unrelated errors', async () => {
      ddb
        .on(TransactWriteCommand)
        .rejects(new ConditionalCheckFailedException({ message: 'x', $metadata: {} }));
      await expect(repo.createAccount(account, ctx)).rejects.toThrow('x');
    });
  });

  describe('updateProfile', () => {
    it('updates only the changed fields with a version condition, plus audit + feed', async () => {
      ddb.on(TransactWriteCommand).resolves({});
      const result = await repo.updateProfile(
        account,
        { phone: '+919900000000', gender: 'FEMALE' },
        ctx,
      );
      expect(result).toBe('UPDATED');

      const items = ddb.commandCalls(TransactWriteCommand)[0]?.args[0].input.TransactItems ?? [];
      expect(items).toHaveLength(3);
      expect(items[0]?.Update).toEqual({
        TableName: TABLE,
        Key: { PK: `USER#${PATIENT_SUB}`, SK: 'ACCOUNT' },
        UpdateExpression:
          'SET #version = :next, #updatedAt = :updatedAt, #phone = :phone, #gender = :gender',
        ConditionExpression: 'attribute_exists(PK) AND #version = :expected',
        ExpressionAttributeNames: {
          '#version': 'version',
          '#updatedAt': 'updatedAt',
          '#phone': 'phone',
          '#gender': 'gender',
        },
        ExpressionAttributeValues: {
          ':expected': 1,
          ':next': 2,
          ':updatedAt': AT,
          ':phone': '+919900000000',
          ':gender': 'FEMALE',
        },
      });
      // Audit records field NAMES only — never the new phone number.
      expect(items[1]?.Put?.Item).toMatchObject({
        action: 'ACCOUNT_UPDATED',
        fields: ['phone', 'gender'],
      });
      expect(JSON.stringify(items[1])).not.toContain('+919900000000');
      expect(items[2]?.Put?.Item).toMatchObject({ changedType: 'ACCOUNT', changedVersion: 2 });
    });

    it('a name change also updates nameLower and the GSI3 sort key', async () => {
      ddb.on(TransactWriteCommand).resolves({});
      await repo.updateProfile(account, { name: '  Riya  Mehta ' }, ctx);
      const update =
        ddb.commandCalls(TransactWriteCommand)[0]?.args[0].input.TransactItems?.[0]?.Update;
      expect(update?.UpdateExpression).toBe(
        'SET #version = :next, #updatedAt = :updatedAt, #name = :name, #nameLower = :nameLower, #GSI3SK = :GSI3SK',
      );
      expect(update?.ExpressionAttributeValues).toMatchObject({
        ':name': '  Riya  Mehta ',
        ':nameLower': 'riya  mehta',
        ':GSI3SK': `riya  mehta#${PATIENT_SUB}`,
      });
    });

    it('null removes the attribute; the audit item still names the field', async () => {
      ddb.on(TransactWriteCommand).resolves({});
      await repo.updateProfile(account, { phone: null, gender: 'OTHER' }, ctx);
      const items = ddb.commandCalls(TransactWriteCommand)[0]?.args[0].input.TransactItems ?? [];
      expect(items[0]?.Update?.UpdateExpression).toBe(
        'SET #version = :next, #updatedAt = :updatedAt, #gender = :gender REMOVE #phone',
      );
      expect(items[0]?.Update?.ExpressionAttributeNames).toMatchObject({ '#phone': 'phone' });
      expect(items[0]?.Update?.ExpressionAttributeValues).not.toHaveProperty(':phone');
      expect(items[1]?.Put?.Item).toMatchObject({ fields: ['phone', 'gender'] });
    });

    it('never sends undefined values', async () => {
      ddb.on(TransactWriteCommand).resolves({});
      await repo.updateProfile(account, { phone: undefined, gender: 'OTHER' }, ctx);
      const update =
        ddb.commandCalls(TransactWriteCommand)[0]?.args[0].input.TransactItems?.[0]?.Update;
      expect(update?.ExpressionAttributeNames).not.toHaveProperty('#phone');
    });

    it('returns CONFLICT when the version condition fails', async () => {
      ddb.on(TransactWriteCommand).rejects(cancelled(['ConditionalCheckFailed', 'None', 'None']));
      expect(await repo.updateProfile(account, { gender: 'OTHER' }, ctx)).toBe('CONFLICT');
    });

    it('re-throws other failures', async () => {
      ddb.on(TransactWriteCommand).rejects(new Error('throttled'));
      await expect(repo.updateProfile(account, { gender: 'OTHER' }, ctx)).rejects.toThrow(
        'throttled',
      );
    });
  });
});
