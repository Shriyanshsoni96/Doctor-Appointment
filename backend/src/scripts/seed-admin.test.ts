import { describe, expect, it, vi } from 'vitest';
import type { AccountService } from '../domain/account-service.js';
import { parseSeedAdminArgs, seedAdmin } from './seed-admin.js';

const validArgs = [
  '--email',
  'admin@example.com',
  '--name',
  'Platform Admin',
  '--user-pool-id',
  'ap-south-1_AbC123',
  '--table',
  'medicare-dev',
];

describe('seed-admin', () => {
  it('parses and validates arguments (region defaults to ap-south-1)', () => {
    expect(parseSeedAdminArgs(validArgs)).toEqual({
      email: 'admin@example.com',
      name: 'Platform Admin',
      'user-pool-id': 'ap-south-1_AbC123',
      table: 'medicare-dev',
      region: 'ap-south-1',
    });
  });

  it('reports which arguments are missing or invalid', () => {
    expect(() => parseSeedAdminArgs(['--email', 'nope'])).toThrow(
      /--email, --name, --user-pool-id, --table/,
    );
  });

  it('rejects unknown flags', () => {
    expect(() => parseSeedAdminArgs([...validArgs, '--role', 'ADMIN'])).toThrow();
  });

  it('delegates to AccountService.seedAdmin and describes the outcome', async () => {
    const seed = vi
      .fn()
      .mockResolvedValueOnce({ userId: 'u1', invited: true })
      .mockResolvedValueOnce({ userId: 'u1', invited: false });
    const service = { seedAdmin: seed } as unknown as AccountService;
    const args = parseSeedAdminArgs(validArgs);

    expect(await seedAdmin(args, service)).toMatch(/created \(u1\).*temporary password/);
    expect(await seedAdmin(args, service)).toMatch(/already existed \(u1\)/);
    expect(seed).toHaveBeenCalledWith({
      userPoolId: 'ap-south-1_AbC123',
      email: 'admin@example.com',
      name: 'Platform Admin',
    });
  });
});
