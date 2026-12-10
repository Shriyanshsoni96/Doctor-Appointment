import type { Role, UpdateMeRequest } from '@medicare/shared';
import { AppError, notFound } from '../lib/app-error.js';
import type { Clock } from '../lib/clock.js';
import { logger } from '../lib/logger.js';
import { toAccountDto } from '../dto/account.js';
import type { IdentityProvider } from '../integrations/cognito.js';
import type {
  AccountRecord,
  AccountStore,
  ProfileChanges,
  ProfileField,
} from '../repositories/account-repository.js';
import type { WriteContext } from '../repositories/audit-feed.js';

/**
 * Account rules (ARCHITECTURE §4, API_SPEC §4.1).
 * - Users read and update only their OWN account; the id always comes from the verified
 *   token, never from the request.
 * - Role and status are never user-editable (not in the PATCH schema, never copied here).
 * - Self sign-up creates PATIENT accounts only. Doctors are created by admins (Phase 2);
 *   admins only by the seed script.
 */

export interface RequestMeta {
  requestId?: string | undefined;
  sourceIp?: string | undefined;
}

export interface Caller {
  userId: string;
  role: Role;
}

const PROFILE_FIELDS: readonly ProfileField[] = ['name', 'phone', 'dateOfBirth', 'gender'];

/** The account after a successful update: absent fields are kept, `null` fields are cleared. */
export function applyProfileChanges(
  current: AccountRecord,
  changes: ProfileChanges,
): AccountRecord {
  const keepOrClear = <T>(change: T | null | undefined, existing: T | undefined) =>
    change === undefined ? existing : (change ?? undefined);
  return {
    ...current,
    name: changes.name ?? current.name,
    phone: keepOrClear(changes.phone, current.phone),
    dateOfBirth: keepOrClear(changes.dateOfBirth, current.dateOfBirth),
    gender: keepOrClear(changes.gender, current.gender),
  };
}

function versionConflict(current: AccountRecord): AppError {
  return new AppError(
    'VERSION_CONFLICT',
    'Your account was changed elsewhere. Reload and try again.',
    { current: toAccountDto(current) },
  );
}

export class AccountService {
  constructor(
    private readonly accounts: AccountStore,
    private readonly clock: Clock,
    private readonly identity?: IdentityProvider,
  ) {}

  async getMe(caller: Caller): Promise<AccountRecord> {
    const account = await this.accounts.getAccount(caller.userId);
    if (!account) throw notFound('Account');
    return account;
  }

  async updateMe(caller: Caller, body: UpdateMeRequest, meta: RequestMeta): Promise<AccountRecord> {
    const current = await this.getMe(caller);
    if (current.version !== body.expectedVersion) throw versionConflict(current);

    const changes: ProfileChanges = {};
    for (const field of PROFILE_FIELDS) {
      const value = body[field];
      // A missing attribute equals null, so clearing an empty field is not a change.
      if (value !== undefined && value !== (current[field] ?? null)) {
        Object.assign(changes, { [field]: value });
      }
    }
    // Nothing actually changed: no write, no version bump, no audit noise.
    if (Object.keys(changes).length === 0) return current;

    const at = this.clock.now().toISOString();
    const ctx: WriteContext = { actorId: caller.userId, actorRole: caller.role, at, ...meta };
    const result = await this.accounts.updateProfile(current, changes, ctx);
    if (result === 'CONFLICT') {
      // Lost a race with another write: report the server copy so the client can merge.
      throw versionConflict((await this.accounts.getAccount(caller.userId)) ?? current);
    }
    return {
      ...applyProfileChanges(current, changes),
      version: current.version + 1,
      updatedAt: at,
    };
  }

  /**
   * Cognito PostConfirmation (self sign-up). Idempotent and self-repairing:
   * 1. create the PATIENT account if missing (conditional put);
   * 2. add the user to the PATIENT group — ONLY if the stored account is a patient.
   * Re-running after a partial failure completes the missing step. An existing account with
   * another role (e.g. an admin-created doctor) is never given the PATIENT group.
   */
  async onSignUpConfirmed(input: {
    userPoolId: string;
    username: string;
    userId: string;
    email: string;
    name: string;
    phone?: string | undefined;
  }): Promise<AccountRecord> {
    const identity = this.requireIdentity();
    const account = await this.ensureAccount(
      { userId: input.userId, email: input.email, name: input.name, phone: input.phone },
      'PATIENT',
    );
    if (account.role !== 'PATIENT') {
      logger.warn('Sign-up confirmation for a non-patient account; group unchanged', {
        userId: input.userId,
        role: account.role,
      });
      return account;
    }
    await identity.addUserToGroup(input.userPoolId, input.username, 'PATIENT');
    return account;
  }

  /**
   * Seed script: create (or reuse) the Cognito user, then the ADMIN account and group.
   * Refuses to promote an existing non-admin account — that must be a deliberate manual action.
   */
  async seedAdmin(input: {
    userPoolId: string;
    email: string;
    name: string;
  }): Promise<{ userId: string; invited: boolean }> {
    const identity = this.requireIdentity();
    const user = await identity.createOrGetUser(input.userPoolId, input);

    const existing = await this.accounts.getAccount(user.userId);
    if (existing && existing.role !== 'ADMIN') {
      throw new AppError(
        'BUSINESS_RULE_VIOLATION',
        `This email already belongs to a ${existing.role} account; it was not changed.`,
      );
    }
    await this.ensureAccount(
      { userId: user.userId, email: input.email, name: input.name },
      'ADMIN',
    );
    await identity.addUserToGroup(input.userPoolId, user.username, 'ADMIN');
    return { userId: user.userId, invited: user.created };
  }

  private async ensureAccount(
    input: { userId: string; email: string; name: string; phone?: string | undefined },
    role: Role,
  ): Promise<AccountRecord> {
    const existing = await this.accounts.getAccount(input.userId);
    if (existing) return existing;

    const at = this.clock.now().toISOString();
    const account: AccountRecord = {
      userId: input.userId,
      role,
      status: 'ACTIVE',
      email: input.email.toLowerCase(),
      name: input.name.trim(),
      phone: input.phone,
      unreadNotifications: 0,
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    const result = await this.accounts.createAccount(account, {
      actorId: input.userId,
      actorRole: 'SYSTEM',
      at,
    });
    if (result === 'CREATED') return account;

    // Created concurrently (e.g. a retried trigger): use the stored copy.
    const stored = await this.accounts.getAccount(input.userId);
    if (!stored) throw new Error('Account create reported EXISTS but the item was not found');
    return stored;
  }

  private requireIdentity(): IdentityProvider {
    if (!this.identity) throw new Error('AccountService needs an IdentityProvider for this call');
    return this.identity;
  }
}
