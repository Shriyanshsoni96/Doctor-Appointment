import type { Account } from '@careloop/shared';
import type { AccountRecord } from '../repositories/account-repository.js';

/**
 * Account DTO (API_SPEC §4.1) — explicit allow-list. Keys, GSI attributes, nameLower and
 * any future internal fields can never leak because they are simply not copied.
 */
export function toAccountDto(account: AccountRecord): Account {
  return {
    id: account.userId,
    role: account.role,
    status: account.status,
    email: account.email,
    name: account.name,
    ...(account.phone !== undefined ? { phone: account.phone } : {}),
    ...(account.dateOfBirth !== undefined ? { dateOfBirth: account.dateOfBirth } : {}),
    ...(account.gender !== undefined ? { gender: account.gender } : {}),
    unreadNotifications: account.unreadNotifications,
    version: account.version,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}
