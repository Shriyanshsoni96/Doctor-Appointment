import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import {
  GetCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type { AccountStatus, Gender, Role } from '@careloop/shared';
import { newId } from '../lib/ids.js';
import type { AccountStatusLookup } from '../middleware/auth.js';
import { buildAuditItem, buildFeedItem, type WriteContext } from './audit-feed.js';
import { keys } from './keys.js';

/**
 * Private account items: USER#{userId} / ACCOUNT (DATABASE.md §3, §3.1).
 * Every write is one TransactWriteItems with the audit item and a change-feed item.
 */

/** Domain view of an account (no DynamoDB keys). */
export interface AccountRecord {
  userId: string;
  role: Role;
  status: AccountStatus;
  email: string;
  name: string;
  phone?: string | undefined;
  dateOfBirth?: string | undefined;
  gender?: Gender | undefined;
  unreadNotifications: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Fields a user may change on their own account (PATCH /me). */
export type ProfileField = 'name' | 'phone' | 'dateOfBirth' | 'gender';
/** `null` removes an optional attribute; an absent (or undefined) field is left unchanged. */
export interface ProfileChanges {
  name?: string | undefined;
  phone?: string | null | undefined;
  dateOfBirth?: string | null | undefined;
  gender?: Gender | null | undefined;
}

export type CreateResult = 'CREATED' | 'EXISTS';
export type UpdateResult = 'UPDATED' | 'CONFLICT';

/** What the domain layer needs; the class below is the DynamoDB implementation. */
export interface AccountStore extends AccountStatusLookup {
  getAccount(userId: string): Promise<AccountRecord | null>;
  createAccount(account: AccountRecord, ctx: WriteContext): Promise<CreateResult>;
  updateProfile(
    current: AccountRecord,
    changes: ProfileChanges,
    ctx: WriteContext,
  ): Promise<UpdateResult>;
}

const nameLower = (name: string) => name.trim().toLowerCase();

function toItem(account: AccountRecord): Record<string, unknown> {
  const lower = nameLower(account.name);
  return {
    ...keys.account(account.userId),
    ...keys.accountByEmail(account.email),
    ...keys.accountByRole(account.role, lower, account.userId),
    entityType: 'ACCOUNT',
    userId: account.userId,
    role: account.role,
    status: account.status,
    email: account.email.toLowerCase(),
    name: account.name,
    nameLower: lower,
    phone: account.phone,
    dateOfBirth: account.dateOfBirth,
    gender: account.gender,
    unreadNotifications: account.unreadNotifications,
    version: account.version,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

function fromItem(item: Record<string, unknown>): AccountRecord {
  return {
    userId: item.userId as string,
    role: item.role as Role,
    status: item.status as AccountStatus,
    email: item.email as string,
    name: item.name as string,
    phone: item.phone as string | undefined,
    dateOfBirth: item.dateOfBirth as string | undefined,
    gender: item.gender as Gender | undefined,
    unreadNotifications: (item.unreadNotifications as number | undefined) ?? 0,
    version: item.version as number,
    createdAt: item.createdAt as string,
    updatedAt: item.updatedAt as string,
  };
}

/**
 * True when the transaction was cancelled because the condition on the item at `index`
 * (the account write, always first) was false. Any other cause is re-thrown by callers.
 */
function isConditionFailure(error: unknown, index = 0): boolean {
  return (
    error instanceof TransactionCanceledException &&
    error.CancellationReasons?.[index]?.Code === 'ConditionalCheckFailed'
  );
}

export class AccountRepository implements AccountStore {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly ids: () => string = newId,
  ) {}

  /** AP1. Strongly consistent so a just-disabled account is seen immediately. */
  async getAccount(userId: string): Promise<AccountRecord | null> {
    const result = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: keys.account(userId),
        ConsistentRead: true,
      }),
    );
    return result.Item ? fromItem(result.Item) : null;
  }

  async getAccountStatus(userId: string): Promise<{ status: AccountStatus; role: Role } | null> {
    const account = await this.getAccount(userId);
    return account ? { status: account.status, role: account.role } : null;
  }

  /** Creates the account only if it does not exist yet (idempotent sign-up / seeding). */
  async createAccount(account: AccountRecord, ctx: WriteContext): Promise<CreateResult> {
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: toItem(account),
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            this.auditPut(ctx, 'ACCOUNT_CREATED', account.userId),
            this.feedPut(ctx, account.userId, account.version),
          ],
        }),
      );
      return 'CREATED';
    } catch (error) {
      if (isConditionFailure(error)) return 'EXISTS';
      throw error;
    }
  }

  /**
   * Optimistic-locking update (DATABASE.md §6.5): succeeds only if the stored version still
   * equals `current.version`. Returns CONFLICT otherwise; the caller re-reads and reports.
   */
  async updateProfile(
    current: AccountRecord,
    changes: ProfileChanges,
    ctx: WriteContext,
  ): Promise<UpdateResult> {
    const names: Record<string, string> = { '#version': 'version', '#updatedAt': 'updatedAt' };
    const values: Record<string, unknown> = {
      ':expected': current.version,
      ':next': current.version + 1,
      ':updatedAt': ctx.at,
    };
    const sets = ['#version = :next', '#updatedAt = :updatedAt'];

    const set = (field: string, value: unknown) => {
      names[`#${field}`] = field;
      values[`:${field}`] = value;
      sets.push(`#${field} = :${field}`);
    };

    const fields = (Object.keys(changes) as ProfileField[]).filter(
      (field) => changes[field] !== undefined,
    );
    const removes: string[] = [];
    for (const field of fields) {
      if (changes[field] === null) {
        names[`#${field}`] = field;
        removes.push(`#${field}`);
      } else {
        set(field, changes[field]);
      }
    }
    if (changes.name !== undefined) {
      const lower = nameLower(changes.name);
      set('nameLower', lower);
      set('GSI3SK', keys.accountByRole(current.role, lower, current.userId).GSI3SK);
    }

    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: keys.account(current.userId),
                UpdateExpression:
                  `SET ${sets.join(', ')}` +
                  (removes.length > 0 ? ` REMOVE ${removes.join(', ')}` : ''),
                ConditionExpression: 'attribute_exists(PK) AND #version = :expected',
                ExpressionAttributeNames: names,
                ExpressionAttributeValues: values,
              },
            },
            this.auditPut(ctx, 'ACCOUNT_UPDATED', current.userId, fields),
            this.feedPut(ctx, current.userId, current.version + 1),
          ],
        }),
      );
      return 'UPDATED';
    } catch (error) {
      if (isConditionFailure(error)) return 'CONFLICT';
      throw error;
    }
  }

  private auditPut(
    ctx: WriteContext,
    action: 'ACCOUNT_CREATED' | 'ACCOUNT_UPDATED',
    userId: string,
    fields?: readonly string[],
  ) {
    return {
      Put: {
        TableName: this.tableName,
        Item: buildAuditItem(ctx, {
          auditId: this.ids(),
          action,
          entityType: 'ACCOUNT',
          entityId: userId,
          ...(fields ? { fields } : {}),
        }),
        // Append-only: never overwrite an existing audit entry.
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    };
  }

  private feedPut(ctx: WriteContext, userId: string, version: number) {
    return {
      Put: {
        TableName: this.tableName,
        Item: buildFeedItem(ctx, {
          feedId: this.ids(),
          userId,
          changedType: 'ACCOUNT',
          changedId: userId,
          changedVersion: version,
        }),
      },
    };
  }
}
