import type { Account, ErrorCode, NotificationType } from '@careloop/shared';
import type { DemoDb } from './db';

/** Helpers shared by the demo API handlers. */

export class DemoError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export type Body = Record<string, unknown>;
export interface Context {
  db: DemoDb;
  me: Account;
  now: Date;
  query: URLSearchParams;
  body: Body;
  params: string[];
}
export type Result = { status?: number; data: unknown; meta?: Record<string, unknown> };
export type Handler = (c: Context) => Result | Promise<Result>;

/** The scheduler has no signed-in user. */
export type Scope = Pick<Context, 'db' | 'now'>;

export const newId = () => crypto.randomUUID();
export const notFound = () => new DemoError('NOT_FOUND', 'Not found');
export const ok = (data: unknown, status = 200): Result => ({ status, data });

export function found<T>(value: T | undefined): T {
  if (value === undefined) throw notFound();
  return value;
}

export function text(body: Body, field: string, min: number, max: number): string {
  const raw = body[field];
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value.length < min || value.length > max) {
    throw new DemoError('VALIDATION_ERROR', `${field} must have ${min} to ${max} characters`);
  }
  return value;
}

export function checkVersion(current: { version: number }, body: Body): void {
  if (current.version !== body.expectedVersion) {
    throw new DemoError('VERSION_CONFLICT', 'This was changed elsewhere. Please review.', {
      current,
    });
  }
}

export function page<T>(items: T[], query: URLSearchParams): Result {
  const limit = Math.min(Number(query.get('limit') ?? 20), 50);
  const start = Number(query.get('cursor') ?? 0);
  const next = start + limit;
  return {
    data: items.slice(start, next),
    meta: { nextCursor: next < items.length ? String(next) : null },
  };
}

export const newestFirst = <T extends { createdAt: string }>(items: T[]) =>
  [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export function notify(
  c: Scope,
  userId: string,
  type: NotificationType,
  title: string,
  body: string,
  appointmentId: string,
): void {
  c.db.notifications.push({
    id: newId(),
    userId,
    type,
    title,
    body,
    entityType: 'APPOINTMENT',
    entityId: appointmentId,
    read: false,
    createdAt: c.now.toISOString(),
  });
}

export function audit(
  c: Scope,
  actor: Account | null,
  action: string,
  entityType: string,
  entityId: string,
  extra: { changes?: Record<string, { from: string; to: string }>; fields?: string[] } = {},
): void {
  c.db.audit.push({
    id: newId(),
    at: c.now.toISOString(),
    actorId: actor?.id ?? 'SYSTEM',
    actorRole: actor?.role ?? 'SYSTEM',
    action,
    entityType,
    entityId,
    ...extra,
    requestId: newId(),
    sourceIp: '203.0.113.10',
  });
}
