import { describe, expect, it } from 'vitest';
import { AppError } from '../lib/app-error.js';
import { getIdempotencyKey } from './idempotency.js';

const KEY = '7f0c6a1e-5b9d-4c1a-9a5e-2f3b4c5d6e7f';

describe('getIdempotencyKey', () => {
  it('reads the header case-insensitively', () => {
    expect(getIdempotencyKey({ headers: { 'idempotency-key': KEY } }, true)).toBe(KEY);
    expect(getIdempotencyKey({ headers: { 'Idempotency-Key': KEY } }, true)).toBe(KEY);
  });

  it('returns undefined when optional and absent', () => {
    expect(getIdempotencyKey({ headers: {} }, false)).toBeUndefined();
  });

  it('requires the header on idempotent endpoints', () => {
    expect(() => getIdempotencyKey({ headers: {} }, true)).toThrow(AppError);
    try {
      getIdempotencyKey({ headers: { 'Idempotency-Key': '' } }, true);
    } catch (error) {
      expect((error as AppError).code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    }
  });

  it('rejects keys that are not UUIDs', () => {
    try {
      getIdempotencyKey({ headers: { 'Idempotency-Key': 'abc' } }, false);
      expect.unreachable();
    } catch (error) {
      expect((error as AppError).code).toBe('VALIDATION_ERROR');
    }
  });
});
