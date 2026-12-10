import { describe, expect, it } from 'vitest';
import {
  emailSchema,
  entityIdSchema,
  isoDateTimeSchema,
  paginationQuerySchema,
  paiseSchema,
  phoneSchema,
} from './common.js';
import { updateMeRequestSchema } from './account.js';

describe('common schemas', () => {
  it('accepts ULIDs and rejects other ids', () => {
    expect(entityIdSchema.safeParse('01JEX5Z7G8Q1V2W3X4Y5Z6A7B8').success).toBe(true);
    expect(entityIdSchema.safeParse('not-a-ulid').success).toBe(false);
  });

  it('requires UTC timestamps', () => {
    expect(isoDateTimeSchema.safeParse('2026-12-10T04:30:00Z').success).toBe(true);
    expect(isoDateTimeSchema.safeParse('2026-12-10T10:00:00+05:30').success).toBe(false);
    expect(isoDateTimeSchema.safeParse('2026-12-10').success).toBe(false);
  });

  it('only allows non-negative integer paise', () => {
    expect(paiseSchema.safeParse(50000).success).toBe(true);
    expect(paiseSchema.safeParse(-1).success).toBe(false);
    expect(paiseSchema.safeParse(10.5).success).toBe(false);
    expect(paiseSchema.safeParse(10_000_001).success).toBe(false);
  });

  it('lower-cases emails', () => {
    expect(emailSchema.parse('Patient@Example.COM')).toBe('patient@example.com');
    expect(emailSchema.safeParse('nope').success).toBe(false);
  });

  it('validates E.164 phone numbers', () => {
    expect(phoneSchema.safeParse('+919876543210').success).toBe(true);
    expect(phoneSchema.safeParse('98765 43210').success).toBe(false);
  });

  it('coerces and bounds pagination', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.parse({ limit: '5', cursor: 'abc' })).toEqual({
      limit: 5,
      cursor: 'abc',
    });
    expect(paginationQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  });
});

describe('updateMeRequestSchema', () => {
  it('accepts a valid partial update', () => {
    const result = updateMeRequestSchema.safeParse({ name: '  Riya Shah ', expectedVersion: 3 });
    expect(result.success).toBe(true);
    expect(result.data?.name).toBe('Riya Shah');
  });

  it('requires expectedVersion', () => {
    expect(updateMeRequestSchema.safeParse({ name: 'Riya Shah' }).success).toBe(false);
  });

  it('requires at least one field to change', () => {
    expect(updateMeRequestSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
  });

  it.each(['phone', 'dateOfBirth', 'gender'])('accepts null to clear %s', (field) => {
    const result = updateMeRequestSchema.safeParse({ [field]: null, expectedVersion: 1 });
    expect(result.success).toBe(true);
    expect(result.data).toEqual({ [field]: null, expectedVersion: 1 });
  });

  it('does not allow the name to be cleared', () => {
    expect(updateMeRequestSchema.safeParse({ name: null, expectedVersion: 1 }).success).toBe(false);
  });

  it('rejects unknown fields such as role (no privilege escalation via profile update)', () => {
    const result = updateMeRequestSchema.safeParse({
      name: 'Riya Shah',
      role: 'ADMIN',
      expectedVersion: 1,
    });
    expect(result.success).toBe(false);
  });
});
