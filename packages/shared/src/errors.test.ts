import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_HTTP_STATUS, httpStatusFor, isErrorCode } from './errors.js';
import { isRole } from './enums.js';

describe('error codes', () => {
  it('maps every code to a 4xx/5xx status', () => {
    for (const code of ERROR_CODES) {
      const status = httpStatusFor(code);
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(600);
    }
  });

  it('uses the statuses documented in API_SPEC §2', () => {
    expect(ERROR_HTTP_STATUS.VALIDATION_ERROR).toBe(400);
    expect(ERROR_HTTP_STATUS.UNAUTHENTICATED).toBe(401);
    expect(ERROR_HTTP_STATUS.ACCOUNT_DISABLED).toBe(403);
    expect(ERROR_HTTP_STATUS.NOT_FOUND).toBe(404);
    expect(ERROR_HTTP_STATUS.SLOT_UNAVAILABLE).toBe(409);
    expect(ERROR_HTTP_STATUS.PAYMENT_VERIFICATION_FAILED).toBe(422);
    expect(ERROR_HTTP_STATUS.RATE_LIMITED).toBe(429);
  });

  it('recognises valid codes only', () => {
    expect(isErrorCode('NOT_FOUND')).toBe(true);
    expect(isErrorCode('toString')).toBe(false);
    expect(isErrorCode('SOMETHING_ELSE')).toBe(false);
    expect(isErrorCode(42)).toBe(false);
  });
});

describe('isRole', () => {
  it('accepts only the three roles', () => {
    expect(isRole('ADMIN')).toBe(true);
    expect(isRole('DOCTOR')).toBe(true);
    expect(isRole('PATIENT')).toBe(true);
    expect(isRole('admin')).toBe(false);
    expect(isRole('SUPERUSER')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});
