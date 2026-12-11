import type { Role } from '@careloop/shared';
import { keys } from './keys.js';

/**
 * Builders for the audit and change-feed items that every business transaction
 * includes (DATABASE.md §9, §11; instructions.md rule 15).
 *
 * Audit entries contain IDs, actions, roles and field NAMES only — never values of
 * personal or medical fields.
 */

export type AuditAction = 'ACCOUNT_CREATED' | 'ACCOUNT_UPDATED';
export type AuditActorRole = Role | 'SYSTEM';
export type FeedEntityType = 'ACCOUNT';

/** Who did it and in which request; shared by the audit and feed items of one transaction. */
export interface WriteContext {
  actorId: string;
  actorRole: AuditActorRole;
  /** Server time of the change (from Clock), ISO-8601 UTC. */
  at: string;
  requestId?: string | undefined;
  sourceIp?: string | undefined;
}

export interface AuditInput {
  auditId: string;
  action: AuditAction;
  entityType: FeedEntityType;
  entityId: string;
  /** Names of changed fields (no values). */
  fields?: readonly string[];
}

const FEED_RETENTION_SECONDS = 30 * 24 * 60 * 60;

export function buildAuditItem(ctx: WriteContext, input: AuditInput): Record<string, unknown> {
  return {
    ...keys.audit(ctx.at, input.auditId),
    ...keys.auditByActor(ctx.actorId, input.auditId),
    ...keys.auditByEntity(input.entityType, input.entityId, input.auditId),
    entityType: 'AUDIT',
    id: input.auditId,
    at: ctx.at,
    actorId: ctx.actorId,
    actorRole: ctx.actorRole,
    action: input.action,
    targetType: input.entityType,
    targetId: input.entityId,
    fields: input.fields && input.fields.length > 0 ? [...input.fields] : undefined,
    requestId: ctx.requestId,
    sourceIp: ctx.sourceIp,
    // No `ttl`: audit logs are never expired (DATABASE.md §10).
  };
}

export interface FeedInput {
  feedId: string;
  userId: string;
  changedType: FeedEntityType;
  changedId: string;
  changedVersion: number;
}

export function buildFeedItem(ctx: WriteContext, input: FeedInput): Record<string, unknown> {
  return {
    ...keys.feed(input.userId, ctx.at, input.feedId),
    entityType: 'FEED',
    changedType: input.changedType,
    changedId: input.changedId,
    changedVersion: input.changedVersion,
    op: 'UPSERT',
    // Housekeeping only (DATABASE.md §10): old cursors force a client reset.
    ttl: Math.floor(Date.parse(ctx.at) / 1000) + FEED_RETENTION_SECONDS,
  };
}
