import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@medicare/shared';
import { DOCTOR_SUB, PATIENT_SUB } from '../../test-utils/events.js';
import { AppError } from '../lib/app-error.js';
import { fixedClock } from '../lib/clock.js';
import type { IdentityProvider } from '../integrations/cognito.js';
import type {
  AccountRecord,
  AccountStore,
  CreateResult,
  ProfileChanges,
  UpdateResult,
} from '../repositories/account-repository.js';
import type { WriteContext } from '../repositories/audit-feed.js';
import { AccountService, applyProfileChanges } from './account-service.js';

const NOW = '2026-12-06T10:00:00.000Z';
const clock = fixedClock(NOW);

/** In-memory AccountStore that mimics the conditional writes of the DynamoDB repository. */
class FakeStore implements AccountStore {
  readonly items = new Map<string, AccountRecord>();
  readonly writes: { op: string; ctx: WriteContext; changes?: ProfileChanges }[] = [];
  /** Simulate a concurrent writer winning the race on the next update. */
  raceOnNextUpdate = false;

  getAccount(userId: string) {
    return Promise.resolve(this.items.get(userId) ?? null);
  }
  async getAccountStatus(userId: string) {
    const a = await this.getAccount(userId);
    return a ? { status: a.status, role: a.role } : null;
  }
  createAccount(account: AccountRecord, ctx: WriteContext): Promise<CreateResult> {
    this.writes.push({ op: 'create', ctx });
    if (this.items.has(account.userId)) return Promise.resolve('EXISTS');
    this.items.set(account.userId, account);
    return Promise.resolve('CREATED');
  }
  updateProfile(
    current: AccountRecord,
    changes: ProfileChanges,
    ctx: WriteContext,
  ): Promise<UpdateResult> {
    this.writes.push({ op: 'update', ctx, changes });
    const stored = this.items.get(current.userId);
    if (this.raceOnNextUpdate && stored) {
      this.raceOnNextUpdate = false;
      this.items.set(current.userId, { ...stored, version: stored.version + 1, name: 'Other' });
    }
    const latest = this.items.get(current.userId);
    if (latest?.version !== current.version) return Promise.resolve('CONFLICT');
    this.items.set(current.userId, {
      ...applyProfileChanges(latest, changes),
      version: latest.version + 1,
      updatedAt: ctx.at,
    });
    return Promise.resolve('UPDATED');
  }
}

function makeAccount(userId: string, role: Role, overrides: Partial<AccountRecord> = {}) {
  return {
    userId,
    role,
    status: 'ACTIVE',
    email: `${role.toLowerCase()}@example.com`,
    name: 'Test User',
    unreadNotifications: 0,
    version: 3,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  } satisfies AccountRecord;
}

function fakeIdentity(overrides: Partial<IdentityProvider> = {}) {
  return {
    addUserToGroup: vi.fn<IdentityProvider['addUserToGroup']>().mockResolvedValue(undefined),
    createOrGetUser: vi
      .fn<IdentityProvider['createOrGetUser']>()
      .mockResolvedValue({ username: 'admin@example.com', userId: PATIENT_SUB, created: true }),
    ...overrides,
  };
}

const patient = { userId: PATIENT_SUB, role: 'PATIENT' as const };

describe('AccountService', () => {
  let store: FakeStore;
  let service: AccountService;

  beforeEach(() => {
    store = new FakeStore();
    service = new AccountService(store, clock);
  });

  describe('getMe', () => {
    it('returns the caller’s own account', async () => {
      store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'PATIENT'));
      expect((await service.getMe(patient)).userId).toBe(PATIENT_SUB);
    });

    it('404s when the account does not exist', async () => {
      await expect(service.getMe(patient)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('updateMe', () => {
    beforeEach(() => store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'PATIENT')));

    it('writes only fields that actually changed and bumps the version', async () => {
      const updated = await service.updateMe(
        patient,
        { name: 'Test User', phone: '+919812345678', expectedVersion: 3 },
        { requestId: 'r1', sourceIp: '203.0.113.1' },
      );
      expect(store.writes).toHaveLength(1);
      expect(store.writes[0]?.changes).toEqual({ phone: '+919812345678' });
      expect(store.writes[0]?.ctx).toEqual({
        actorId: PATIENT_SUB,
        actorRole: 'PATIENT',
        at: NOW,
        requestId: 'r1',
        sourceIp: '203.0.113.1',
      });
      expect(updated).toMatchObject({ phone: '+919812345678', version: 4, updatedAt: NOW });
      expect(store.items.get(PATIENT_SUB)?.version).toBe(4);
    });

    it('clears optional fields sent as null and keeps the others', async () => {
      store.items.set(
        PATIENT_SUB,
        makeAccount(PATIENT_SUB, 'PATIENT', { phone: '+919812345678', gender: 'FEMALE' }),
      );
      const updated = await service.updateMe(patient, { phone: null, expectedVersion: 3 }, {});
      expect(store.writes[0]?.changes).toEqual({ phone: null });
      expect(updated.phone).toBeUndefined();
      expect(updated).toMatchObject({ gender: 'FEMALE', version: 4 });
    });

    it('clearing a field that is already empty writes nothing', async () => {
      const result = await service.updateMe(
        patient,
        { phone: null, dateOfBirth: null, gender: null, expectedVersion: 3 },
        {},
      );
      expect(store.writes).toHaveLength(0);
      expect(result.version).toBe(3);
    });

    it('skips the write entirely when nothing changed', async () => {
      const result = await service.updateMe(patient, { name: 'Test User', expectedVersion: 3 }, {});
      expect(store.writes).toHaveLength(0);
      expect(result.version).toBe(3);
    });

    it('409 VERSION_CONFLICT with the server copy when expectedVersion is stale', async () => {
      const error = await service
        .updateMe(patient, { gender: 'FEMALE', expectedVersion: 2 }, {})
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        code: 'VERSION_CONFLICT',
        details: { current: { id: PATIENT_SUB, version: 3 } },
      });
      expect(store.writes).toHaveLength(0);
    });

    it('409 VERSION_CONFLICT with the LATEST copy when a concurrent write wins', async () => {
      store.raceOnNextUpdate = true;
      await expect(
        service.updateMe(patient, { gender: 'FEMALE', expectedVersion: 3 }, {}),
      ).rejects.toMatchObject({
        code: 'VERSION_CONFLICT',
        details: { current: { version: 4, name: 'Other' } },
      });
    });

    it('cannot change role or status (not part of the request type, never copied)', async () => {
      const body = { gender: 'OTHER', expectedVersion: 3, role: 'ADMIN', status: 'DISABLED' };
      await service.updateMe(patient, body as never, {});
      expect(store.writes[0]?.changes).toEqual({ gender: 'OTHER' });
      expect(store.items.get(PATIENT_SUB)).toMatchObject({ role: 'PATIENT', status: 'ACTIVE' });
    });

    it('only ever touches the caller’s own account', async () => {
      store.items.set(DOCTOR_SUB, makeAccount(DOCTOR_SUB, 'DOCTOR'));
      await service.updateMe(patient, { phone: '+919811111111', expectedVersion: 3 }, {});
      expect(store.items.get(DOCTOR_SUB)?.version).toBe(3);
    });
  });

  describe('onSignUpConfirmed', () => {
    const input = {
      userPoolId: 'ap-south-1_pool',
      username: 'cognito-username',
      userId: PATIENT_SUB,
      email: 'New.User@Example.com',
      name: '  New User ',
      phone: '+919812345678',
    };

    it('creates an ACTIVE PATIENT account (v1, SYSTEM actor) and adds the PATIENT group', async () => {
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      const account = await service.onSignUpConfirmed(input);

      expect(account).toEqual({
        userId: PATIENT_SUB,
        role: 'PATIENT',
        status: 'ACTIVE',
        email: 'new.user@example.com',
        name: 'New User',
        phone: '+919812345678',
        unreadNotifications: 0,
        version: 1,
        createdAt: NOW,
        updatedAt: NOW,
      });
      expect(store.writes[0]?.ctx.actorRole).toBe('SYSTEM');
      expect(identity.addUserToGroup).toHaveBeenCalledWith(
        'ap-south-1_pool',
        'cognito-username',
        'PATIENT',
      );
    });

    it('is idempotent: a re-run keeps the account and re-adds the group (repairs partial runs)', async () => {
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      await service.onSignUpConfirmed(input);
      await service.onSignUpConfirmed(input);
      expect(store.writes.filter((w) => w.op === 'create')).toHaveLength(1);
      expect(identity.addUserToGroup).toHaveBeenCalledTimes(2);
    });

    it('never gives the PATIENT group to an existing non-patient account', async () => {
      store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'DOCTOR'));
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      const account = await service.onSignUpConfirmed(input);
      expect(account.role).toBe('DOCTOR');
      expect(identity.addUserToGroup).not.toHaveBeenCalled();
    });

    it('uses the stored copy when a concurrent run created the account first', async () => {
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      const create = store.createAccount.bind(store);
      vi.spyOn(store, 'createAccount').mockImplementationOnce(async (a, c) => {
        store.items.set(a.userId, { ...a, name: 'Winner' });
        await create(a, c);
        return 'EXISTS';
      });
      expect((await service.onSignUpConfirmed(input)).name).toBe('Winner');
    });

    it('fails loudly if EXISTS is reported but the item cannot be read', async () => {
      service = new AccountService(store, clock, fakeIdentity());
      vi.spyOn(store, 'createAccount').mockResolvedValueOnce('EXISTS');
      await expect(service.onSignUpConfirmed(input)).rejects.toThrow(/not found/);
    });

    it('requires an identity provider', async () => {
      await expect(service.onSignUpConfirmed(input)).rejects.toThrow(/IdentityProvider/);
    });
  });

  describe('seedAdmin', () => {
    const input = { userPoolId: 'ap-south-1_pool', email: 'Admin@Example.com', name: 'Admin' };

    it('creates the ADMIN account and adds the ADMIN group', async () => {
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      expect(await service.seedAdmin(input)).toEqual({ userId: PATIENT_SUB, invited: true });
      expect(store.items.get(PATIENT_SUB)).toMatchObject({
        role: 'ADMIN',
        email: 'admin@example.com',
      });
      expect(identity.addUserToGroup).toHaveBeenCalledWith(
        'ap-south-1_pool',
        'admin@example.com',
        'ADMIN',
      );
    });

    it('is idempotent for an existing admin', async () => {
      store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'ADMIN'));
      const identity = fakeIdentity({
        createOrGetUser: vi.fn().mockResolvedValue({
          username: 'admin@example.com',
          userId: PATIENT_SUB,
          created: false,
        }),
      });
      service = new AccountService(store, clock, identity);
      expect(await service.seedAdmin(input)).toEqual({ userId: PATIENT_SUB, invited: false });
      expect(store.writes).toHaveLength(0);
    });

    it('refuses to promote an existing patient to admin', async () => {
      store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'PATIENT'));
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      await expect(service.seedAdmin(input)).rejects.toMatchObject({
        code: 'BUSINESS_RULE_VIOLATION',
      });
      expect(identity.addUserToGroup).not.toHaveBeenCalled();
      expect(store.items.get(PATIENT_SUB)?.role).toBe('PATIENT');
    });
  });
});
