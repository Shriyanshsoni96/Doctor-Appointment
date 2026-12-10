import { z } from 'zod';
import {
  emailSchema,
  personNameSchema,
  phoneSchema,
  type CompleteSignUpRequest,
  type Role,
  type UpdateMeRequest,
} from '@medicare/shared';
import { AppError, forbidden, notFound, validationError } from '../lib/app-error.js';
import type { Clock } from '../lib/clock.js';
import { logger } from '../lib/logger.js';
import { toAccountDto } from '../dto/account.js';
import type { IdentityProvider } from '../integrations/cognito.js';
import { zodIssuesToDetails } from '../middleware/validation.js';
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

/** A self-registered Cognito user. Cognito's own rules are looser than ours, so values are raw. */
export interface SignUpUser {
  userPoolId: string;
  username: string;
  userId: string;
  email: string | undefined;
  name: string | undefined;
  phone?: string | undefined;
}

const signUpProfileSchema = z.object({
  email: emailSchema,
  name: personNameSchema,
  phone: phoneSchema.optional(),
});

function assertActive(account: AccountRecord): void {
  if (account.status !== 'ACTIVE') {
    throw new AppError('ACCOUNT_DISABLED', 'This account is disabled');
  }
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
   * Cognito PostConfirmation (self sign-up). Cognito has already confirmed the user and nothing
   * re-runs the trigger after an error, so the order matters:
   * 1. mark the user as self-registered, so `completeSignUp` can finish whatever fails below;
   * 2. create the PATIENT account if missing (conditional put), then add the PATIENT group.
   * Every step is idempotent. Returns null (and changes nothing) for a user of another origin.
   */
  async onSignUpConfirmed(
    input: SignUpUser & { origin?: string | undefined },
  ): Promise<AccountRecord | null> {
    const identity = this.requireIdentity();
    const { userId } = input;
    if (input.origin === undefined) {
      try {
        await identity.setOrigin(input.userPoolId, input.username, 'SELF_SIGN_UP');
      } catch (error) {
        // Still try to finish: the marker only matters if a step below fails as well.
        logger.error('Sign-up origin could not be recorded', {
          userId,
          errorName: error instanceof Error ? error.name : typeof error,
        });
      }
    } else if (input.origin !== 'SELF_SIGN_UP') {
      logger.warn('Sign-up confirmation for a user who did not self-register; ignored', { userId });
      return null;
    }

    const account = await this.ensurePatientAccount(input, {}, {});
    if (account.role !== 'PATIENT') {
      logger.warn('Sign-up confirmation for a non-patient account; group unchanged', {
        userId,
        role: account.role,
      });
      return account;
    }
    await identity.addUserToGroup(input.userPoolId, input.username, 'PATIENT');
    return account;
  }

  /**
   * `POST /me/complete-sign-up`: finishes a self sign-up that stopped half-way. Decides from the
   * live Cognito user and the stored account, never from token claims, and can only ever result
   * in an ACTIVE PATIENT. Anyone not proven to be self-registered is refused (fail closed):
   * an invited doctor or admin without a role must not become a patient.
   */
  async completeSignUp(
    caller: { userPoolId: string; username: string; userId: string },
    corrections: CompleteSignUpRequest,
    meta: RequestMeta,
  ): Promise<AccountRecord> {
    const identity = this.requireIdentity();
    const { userPoolId, username, userId } = caller;
    const refuse = (reason: string): never => {
      logger.warn('Sign-up completion refused', { userId, reason });
      throw forbidden('Your account setup could not be completed. Please contact support.');
    };

    const user = await identity.getUser(userPoolId, username);
    if (user?.userId !== userId) return refuse('USER_NOT_FOUND');
    if (!user.enabled || user.status !== 'CONFIRMED' || !user.emailVerified) {
      return refuse('USER_NOT_ELIGIBLE');
    }

    const existing = await this.accounts.getAccount(userId);
    if (existing) assertActive(existing);
    const roles = await identity.listRoles(userPoolId, username);
    if (roles.length > 0) {
      // Already complete: nothing to change. Any other combination needs a person to look at it.
      if (existing?.role === 'PATIENT' && roles.length === 1 && roles[0] === 'PATIENT') {
        return existing;
      }
      return refuse('UNEXPECTED_ROLE');
    }
    if (user.origin !== 'SELF_SIGN_UP') return refuse('ORIGIN_NOT_SELF_SIGN_UP');

    const account =
      existing ??
      (await this.ensurePatientAccount({ ...caller, ...user, userId }, corrections, meta));
    // Re-checked because another request may have created the account meanwhile.
    assertActive(account);
    if (account.role !== 'PATIENT') return refuse('NOT_A_PATIENT');

    await identity.addUserToGroup(userPoolId, username, 'PATIENT');
    logger.info('Sign-up completed', { userId, accountCreated: existing === null });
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

  /**
   * The stored account, or a new PATIENT one. Sign-up values that cannot be stored are never
   * altered or dropped: creation fails with the field names, and the user corrects them.
   */
  private async ensurePatientAccount(
    user: SignUpUser,
    corrections: CompleteSignUpRequest,
    meta: RequestMeta,
  ): Promise<AccountRecord> {
    const existing = await this.accounts.getAccount(user.userId);
    if (existing) return existing;

    const phone = corrections.phone === undefined ? user.phone : corrections.phone;
    const profile = signUpProfileSchema.safeParse({
      email: user.email,
      name: corrections.name ?? user.name,
      phone: phone ?? undefined,
    });
    if (!profile.success) {
      throw validationError(zodIssuesToDetails(profile.error), 'Please correct your details');
    }
    return this.ensureAccount({ userId: user.userId, ...profile.data }, 'PATIENT', meta);
  }

  private async ensureAccount(
    input: { userId: string; email: string; name: string; phone?: string | undefined },
    role: Role,
    meta: RequestMeta = {},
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
      ...meta,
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
