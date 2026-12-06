import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from './app-error.js';

/**
 * Pagination cursors wrap DynamoDB's LastEvaluatedKey. They are HMAC-signed and
 * bound to a scope (caller + query), so a client cannot edit a cursor to read
 * another user's partition, or replay one cursor against a different query.
 */
export interface CursorContext {
  /** HMAC key (from Secrets Manager in deployed stacks). */
  secret: string;
  /** e.g. `${userId}:appointments:upcoming` */
  scope: string;
}

type CursorKey = Record<string, string | number>;

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

const invalidCursor = () => new AppError('INVALID_CURSOR', 'Invalid pagination cursor');

export function encodeCursor(key: CursorKey, ctx: CursorContext): string {
  const payload = Buffer.from(JSON.stringify({ k: key, s: ctx.scope }), 'utf8').toString(
    'base64url',
  );
  return `${payload}.${sign(payload, ctx.secret)}`;
}

export function decodeCursor(cursor: string, ctx: CursorContext): CursorKey {
  const parts = cursor.split('.');
  if (parts.length !== 2) throw invalidCursor();
  const [payload, signature] = parts as [string, string];

  const expected = Buffer.from(sign(payload, ctx.secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw invalidCursor();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as { s?: unknown }).s !== ctx.scope ||
    typeof (parsed as { k?: unknown }).k !== 'object' ||
    (parsed as { k?: unknown }).k === null
  ) {
    throw invalidCursor();
  }
  return (parsed as { k: CursorKey }).k;
}
