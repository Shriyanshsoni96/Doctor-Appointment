import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@careloop/shared';
import { DOCTOR_SUB, PATIENT_SUB } from '../../test-utils/events.js';
import { AppError } from '../lib/app-error.js';
import { fixedClock } from '../lib/clock.js';
import type { IdentityProvider, IdentityUser } from '../integrations/cognito.js';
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
    setOrigin: vi.fn<IdentityProvider['setOrigin']>().mockResolvedValue(undefined),
    getUser: vi.fn<IdentityProvider['getUser']>().mockResolvedValue(null),
    listRoles: vi.fn<IdentityProvider['listRoles']>().mockResolvedValue([]),
    ...overrides,
  } as { [K in keyof IdentityProvider]: ReturnType<typeof vi.fn<IdentityProvider[K]>> };
}

/** A Cognito with one confirmed user whose marker and groups really change between calls. */
function cognitoWith(overrides: Partial<IdentityUser> = {}, roles: Role[] = []) {
  const user: IdentityUser = {
    userId: PATIENT_SUB,
    enabled: true,
    status: 'CONFIRMED',
    emailVerified: true,
    origin: 'SELF_SIGN_UP',
    email: 'new.user@example.com',
    name: 'New User',
    phone: '+919812345678',
    ...overrides,
  };
  const groups = new Set<Role>(roles);
  const identity = fakeIdentity({
    addUserToGroup: vi.fn<IdentityProvider['addUserToGroup']>((_pool, _username, role) => {
      groups.add(role);
      return Promise.resolve();
    }),
    setOrigin: vi.fn<IdentityProvider['setOrigin']>((_pool, _username, origin) => {
      user.origin = origin;
      return Promise.resolve();
    }),
    getUser: vi.fn<IdentityProvider['getUser']>(() => Promise.resolve({ ...user })),
    listRoles: vi.fn<IdentityProvider['listRoles']>(() => Promise.resolve([...groups])),
  });
  return { identity, groups };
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
      userPoolId: 'ap-southeast-2_pool',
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
        'ap-southeast-2_pool',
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
      expect(account?.role).toBe('DOCTOR');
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
      expect((await service.onSignUpConfirmed(input))?.name).toBe('Winner');
    });

    it('fails loudly if EXISTS is reported but the item cannot be read', async () => {
      service = new AccountService(store, clock, fakeIdentity());
      vi.spyOn(store, 'createAccount').mockResolvedValueOnce('EXISTS');
      await expect(service.onSignUpConfirmed(input)).rejects.toThrow(/not found/);
    });

    it('requires an identity provider', async () => {
      await expect(service.onSignUpConfirmed(input)).rejects.toThrow(/IdentityProvider/);
    });

    it('marks the user as self-registered BEFORE anything that can fail', async () => {
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      vi.spyOn(store, 'getAccount').mockRejectedValueOnce(new Error('dynamodb down'));
      await expect(service.onSignUpConfirmed(input)).rejects.toThrow('dynamodb down');
      expect(identity.setOrigin).toHaveBeenCalledWith(
        'ap-southeast-2_pool',
        'cognito-username',
        'SELF_SIGN_UP',
      );
    });

    it('still completes the sign-up when only the marker cannot be written', async () => {
      const identity = fakeIdentity();
      identity.setOrigin.mockRejectedValueOnce(new Error('throttled'));
      service = new AccountService(store, clock, identity);
      expect((await service.onSignUpConfirmed(input))?.role).toBe('PATIENT');
      expect(identity.addUserToGroup).toHaveBeenCalledTimes(1);
    });

    it('does not rewrite an existing SELF_SIGN_UP marker', async () => {
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      await service.onSignUpConfirmed({ ...input, origin: 'SELF_SIGN_UP' });
      expect(identity.setOrigin).not.toHaveBeenCalled();
      expect(identity.addUserToGroup).toHaveBeenCalledTimes(1);
    });

    it.each(['ADMIN_INVITE', 'SOMETHING_ELSE', ''])(
      'changes nothing for a user whose origin is %j',
      async (origin) => {
        const identity = fakeIdentity();
        service = new AccountService(store, clock, identity);
        expect(await service.onSignUpConfirmed({ ...input, origin })).toBeNull();
        expect(store.writes).toHaveLength(0);
        expect(identity.setOrigin).not.toHaveBeenCalled();
        expect(identity.addUserToGroup).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['name', { name: 'A' }],
      ['name', { name: 'x'.repeat(81) }],
      ['name', { name: undefined }],
      ['phone', { phone: '12345' }],
    ])('never alters or drops an unusable %s: reports it, writes nothing', async (path, bad) => {
      service = new AccountService(store, clock, fakeIdentity());
      await expect(service.onSignUpConfirmed({ ...input, ...bad })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ path }],
      });
      expect(store.writes).toHaveLength(0);
    });
  });

  describe('completeSignUp', () => {
    const caller = { userPoolId: 'pool', username: 'cognito-username', userId: PATIENT_SUB };
    const signUp = { ...caller, email: 'new.user@example.com', name: 'New User' };
    const meta = { requestId: 'r1', sourceIp: '203.0.113.1' };
    const complete = (corrections = {}) => service.completeSignUp(caller, corrections, meta);

    it('creates the missing account with the sign-up details, then adds the role', async () => {
      const { identity, groups } = cognitoWith();
      service = new AccountService(store, clock, identity);
      expect(await complete()).toMatchObject({
        userId: PATIENT_SUB,
        role: 'PATIENT',
        status: 'ACTIVE',
        name: 'New User',
        phone: '+919812345678',
      });
      expect([...groups]).toEqual(['PATIENT']);
      expect(store.writes[0]?.ctx).toMatchObject({ actorRole: 'SYSTEM', ...meta });
    });

    it('adds only the role when the account already exists', async () => {
      store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'PATIENT', { name: 'Kept' }));
      const { identity, groups } = cognitoWith({ name: 'x' });
      service = new AccountService(store, clock, identity);
      expect((await complete()).name).toBe('Kept');
      expect(store.writes).toHaveLength(0);
      expect([...groups]).toEqual(['PATIENT']);
    });

    it('changes nothing when the sign-up is already complete', async () => {
      store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'PATIENT'));
      const { identity } = cognitoWith({ origin: undefined }, ['PATIENT']);
      service = new AccountService(store, clock, identity);
      expect((await complete()).userId).toBe(PATIENT_SUB);
      expect(store.writes).toHaveLength(0);
      expect(identity.addUserToGroup).not.toHaveBeenCalled();
    });

    it.each(['account read', 'account write', 'group'])(
      'recovers a sign-up whose trigger failed at the %s step',
      async (step) => {
        const { identity, groups } = cognitoWith({ origin: undefined });
        service = new AccountService(store, clock, identity);
        const down = new Error('aws down');
        if (step === 'account read') vi.spyOn(store, 'getAccount').mockRejectedValueOnce(down);
        if (step === 'account write') vi.spyOn(store, 'createAccount').mockRejectedValueOnce(down);
        if (step === 'group') identity.addUserToGroup.mockRejectedValueOnce(down);

        await expect(service.onSignUpConfirmed(signUp)).rejects.toThrow('aws down');
        expect([...groups]).toEqual([]);

        await complete();
        expect([...groups]).toEqual(['PATIENT']);
        expect(store.writes).toHaveLength(1);
      },
    );

    it('can be retried after it fails half-way itself', async () => {
      const { identity, groups } = cognitoWith();
      service = new AccountService(store, clock, identity);
      identity.addUserToGroup.mockRejectedValueOnce(new Error('cognito down'));
      await expect(complete()).rejects.toThrow('cognito down');
      await complete();
      await complete();
      expect(store.writes).toHaveLength(1);
      expect([...groups]).toEqual(['PATIENT']);
    });

    it('simultaneous requests create one account', async () => {
      const { identity, groups } = cognitoWith();
      service = new AccountService(store, clock, identity);
      const create = vi.spyOn(store, 'createAccount');
      const results = await Promise.all([complete(), complete(), complete()]);
      expect(results.map((a) => a.userId)).toEqual([PATIENT_SUB, PATIENT_SUB, PATIENT_SUB]);
      // All three really raced; the conditional write let exactly one through.
      const outcomes = await Promise.all(create.mock.results.map((r) => r.value as unknown));
      expect(outcomes.sort()).toEqual(['CREATED', 'EXISTS', 'EXISTS']);
      expect([...groups]).toEqual(['PATIENT']);
    });

    it('asks for a correction instead of changing the details, then uses it', async () => {
      const { identity, groups } = cognitoWith({ name: 'A', phone: '12345' });
      service = new AccountService(store, clock, identity);
      await expect(complete()).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ path: 'name' }, { path: 'phone' }],
      });
      expect(store.items.size).toBe(0);
      expect([...groups]).toEqual([]);

      const account = await complete({ name: 'Asha Rao', phone: null });
      expect(account).toMatchObject({ name: 'Asha Rao', phone: undefined });
    });

    describe('fails closed: no account, no role', () => {
      it.each<[string, Partial<IdentityUser>]>([
        ['an invited user', { origin: 'ADMIN_INVITE' }],
        ['a user without an origin', { origin: undefined }],
        ['an unknown origin', { origin: 'self_sign_up' }],
        ['an empty origin', { origin: '' }],
        ['a disabled Cognito user', { enabled: false }],
        ['an unconfirmed user', { status: 'UNCONFIRMED' }],
        ['an invited user who never signed in', { status: 'FORCE_CHANGE_PASSWORD' }],
        ['an unverified email', { emailVerified: false }],
        ['a username that belongs to someone else', { userId: DOCTOR_SUB }],
      ])('%s', async (_label, overrides) => {
        const { identity } = cognitoWith(overrides);
        service = new AccountService(store, clock, identity);
        await expect(complete()).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(store.writes).toHaveLength(0);
        expect(identity.addUserToGroup).not.toHaveBeenCalled();
      });

      it('a deleted Cognito user', async () => {
        service = new AccountService(store, clock, fakeIdentity());
        await expect(complete()).rejects.toMatchObject({ code: 'FORBIDDEN' });
      });

      it('an existing patient account whose origin is not proven', async () => {
        store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'PATIENT'));
        const { identity } = cognitoWith({ origin: undefined });
        service = new AccountService(store, clock, identity);
        await expect(complete()).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(identity.addUserToGroup).not.toHaveBeenCalled();
      });

      it.each<[string, Role | null, Role[]]>([
        ['doctor account without a role', 'DOCTOR', []],
        ['admin account without a role', 'ADMIN', []],
        ['doctor with account and role', 'DOCTOR', ['DOCTOR']],
        ['doctor role without an account', null, ['DOCTOR']],
        ['patient role without an account (may have been deleted)', null, ['PATIENT']],
        ['patient account with another role', 'PATIENT', ['ADMIN']],
        ['patient account with several roles', 'PATIENT', ['PATIENT', 'DOCTOR']],
      ])('%s', async (_label, accountRole, roles) => {
        if (accountRole) store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, accountRole));
        const { identity } = cognitoWith({}, roles);
        service = new AccountService(store, clock, identity);
        await expect(complete()).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(store.writes).toHaveLength(0);
        expect(identity.addUserToGroup).not.toHaveBeenCalled();
      });

      it('a disabled account, even when its setup is complete', async () => {
        store.items.set(PATIENT_SUB, makeAccount(PATIENT_SUB, 'PATIENT', { status: 'DISABLED' }));
        for (const roles of [[], ['PATIENT']] as Role[][]) {
          const { identity } = cognitoWith({}, roles);
          service = new AccountService(store, clock, identity);
          await expect(complete()).rejects.toMatchObject({ code: 'ACCOUNT_DISABLED' });
          expect(identity.addUserToGroup).not.toHaveBeenCalled();
        }
      });

      it.each([
        ['another role', { role: 'ADMIN' as const }, 'FORBIDDEN'],
        ['a disabled status', { status: 'DISABLED' as const }, 'ACCOUNT_DISABLED'],
      ])('an account created meanwhile with %s', async (_label, stored, code) => {
        const { identity } = cognitoWith();
        service = new AccountService(store, clock, identity);
        vi.spyOn(store, 'createAccount').mockImplementationOnce((account) => {
          store.items.set(account.userId, { ...account, ...stored });
          return Promise.resolve('EXISTS');
        });
        await expect(complete()).rejects.toMatchObject({ code });
        expect(identity.addUserToGroup).not.toHaveBeenCalled();
      });
    });
  });

  describe('seedAdmin', () => {
    const input = { userPoolId: 'ap-southeast-2_pool', email: 'Admin@Example.com', name: 'Admin' };

    it('creates the ADMIN account and adds the ADMIN group', async () => {
      const identity = fakeIdentity();
      service = new AccountService(store, clock, identity);
      expect(await service.seedAdmin(input)).toEqual({ userId: PATIENT_SUB, invited: true });
      expect(store.items.get(PATIENT_SUB)).toMatchObject({
        role: 'ADMIN',
        email: 'admin@example.com',
      });
      expect(identity.addUserToGroup).toHaveBeenCalledWith(
        'ap-southeast-2_pool',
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
