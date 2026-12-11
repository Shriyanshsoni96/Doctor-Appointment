import { describe, expect, it } from 'vitest';
import { AppError, notFound } from '../lib/app-error.js';
import { toErrorResult } from './error-handler.js';

describe('toErrorResult', () => {
  it('maps AppError to its status and uniform body', () => {
    const result = toErrorResult(
      new AppError('SLOT_UNAVAILABLE', 'Slot taken', [{ path: 'slotStartAt', issue: 'taken' }]),
      'req-1',
    );
    expect(result.statusCode).toBe(409);
    expect(JSON.parse(result.body)).toEqual({
      error: {
        code: 'SLOT_UNAVAILABLE',
        message: 'Slot taken',
        details: [{ path: 'slotStartAt', issue: 'taken' }],
        requestId: 'req-1',
      },
    });
  });

  it('omits details when there are none', () => {
    const body = JSON.parse(toErrorResult(notFound('Appointment'), 'req-2').body) as {
      error: Record<string, unknown>;
    };
    expect(body.error).not.toHaveProperty('details');
    expect(body.error.message).toBe('Appointment not found');
  });

  it('hides unexpected errors behind a generic 500', () => {
    const result = toErrorResult(new Error('DynamoDB table careloop-dev secret detail'), 'req-3');
    expect(result.statusCode).toBe(500);
    expect(result.body).not.toContain('secret detail');
    expect(JSON.parse(result.body)).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred',
        requestId: 'req-3',
      },
    });
  });

  it('handles non-Error throwables', () => {
    expect(toErrorResult('boom', 'req-4').statusCode).toBe(500);
  });

  it('maps 5xx AppErrors and keeps extra headers', () => {
    const result = toErrorResult(
      new AppError('UPSTREAM_ERROR', 'Payment provider unavailable'),
      'r',
      {
        Vary: 'Origin',
      },
    );
    expect(result.statusCode).toBe(502);
    expect(result.headers).toMatchObject({ Vary: 'Origin', 'Cache-Control': 'no-store' });
  });
});
