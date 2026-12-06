import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { paginationQuerySchema, updateMeRequestSchema } from '@medicare/shared';
import { AppError } from '../lib/app-error.js';
import { parseJsonBody, parsePathParams, parseQuery } from './validation.js';

const MAX = 1024;

function catchError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('expected an AppError');
}

describe('parseJsonBody', () => {
  it('returns parsed and transformed data', () => {
    const data = parseJsonBody(
      {
        body: JSON.stringify({ name: '  Riya Shah ', expectedVersion: 1 }),
        isBase64Encoded: false,
      },
      updateMeRequestSchema,
      MAX,
    );
    expect(data).toEqual({ name: 'Riya Shah', expectedVersion: 1 });
  });

  it('decodes base64 bodies', () => {
    const body = Buffer.from(JSON.stringify({ name: 'Riya Shah', expectedVersion: 1 })).toString(
      'base64',
    );
    expect(parseJsonBody({ body, isBase64Encoded: true }, updateMeRequestSchema, MAX).name).toBe(
      'Riya Shah',
    );
  });

  it.each([null, ''])('rejects a missing body (%j)', (body) => {
    const error = catchError(() =>
      parseJsonBody({ body, isBase64Encoded: false }, updateMeRequestSchema, MAX),
    );
    expect(error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects malformed JSON', () => {
    const error = catchError(() =>
      parseJsonBody({ body: '{"name":', isBase64Encoded: false }, updateMeRequestSchema, MAX),
    );
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details).toEqual([{ path: '(root)', issue: 'Malformed JSON' }]);
  });

  it('rejects bodies over the size cap before parsing', () => {
    const error = catchError(() =>
      parseJsonBody(
        { body: 'x'.repeat(MAX + 1), isBase64Encoded: false },
        updateMeRequestSchema,
        MAX,
      ),
    );
    expect(error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(error.status).toBe(413);
  });

  it('reports each invalid field with its path', () => {
    const error = catchError(() =>
      parseJsonBody(
        { body: JSON.stringify({ phone: '123', expectedVersion: 0 }), isBase64Encoded: false },
        updateMeRequestSchema,
        MAX,
      ),
    );
    expect(error.code).toBe('VALIDATION_ERROR');
    const paths = (error.details as { path: string }[]).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['phone', 'expectedVersion']));
  });

  it('rejects unknown fields (mass-assignment protection)', () => {
    const error = catchError(() =>
      parseJsonBody(
        {
          body: JSON.stringify({ name: 'Riya', role: 'ADMIN', expectedVersion: 1 }),
          isBase64Encoded: false,
        },
        updateMeRequestSchema,
        MAX,
      ),
    );
    expect(error.code).toBe('VALIDATION_ERROR');
  });
});

describe('parseQuery / parsePathParams', () => {
  it('applies defaults when there is no query string', () => {
    expect(parseQuery({ queryStringParameters: null }, paginationQuerySchema)).toEqual({
      limit: 20,
    });
  });

  it('rejects invalid query values', () => {
    const error = catchError(() =>
      parseQuery({ queryStringParameters: { limit: '500' } }, paginationQuerySchema),
    );
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toBe('Invalid query parameters');
  });

  it('validates path parameters', () => {
    const schema = z.object({ id: z.ulid() });
    expect(
      parsePathParams({ pathParameters: { id: '01JEX5Z7G8Q1V2W3X4Y5Z6A7B8' } }, schema).id,
    ).toBe('01JEX5Z7G8Q1V2W3X4Y5Z6A7B8');
    expect(catchError(() => parsePathParams({ pathParameters: null }, schema)).code).toBe(
      'VALIDATION_ERROR',
    );
  });
});
