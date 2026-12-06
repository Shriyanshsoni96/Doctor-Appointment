import type { Role } from '@medicare/shared';

/**
 * DynamoDB key builders — the ONLY place key strings are assembled (instructions.md rule 10).
 * Formats follow docs/DATABASE.md §3 exactly. Entities are added here as phases need them.
 */

/** Key parts must be non-empty and must not contain the '#' separator. */
function part(value: string, name: string): string {
  if (value === '' || value.includes('#')) {
    throw new Error(`Invalid key part: ${name}`);
  }
  return value;
}

export interface PrimaryKey {
  PK: string;
  SK: string;
}

/** 'YYYY-MM-DD' (UTC) of an ISO-8601 instant. */
const utcDate = (iso: string) => iso.slice(0, 10);

export const keys = {
  /** USER#{userId} / ACCOUNT — private account (all roles). */
  account: (userId: string): PrimaryKey => ({
    PK: `USER#${part(userId, 'userId')}`,
    SK: 'ACCOUNT',
  }),

  /**
   * GSI1: EMAIL#{emailLower} / ACCOUNT (AP2). Only ever matched exactly, so a '#' that is
   * legal in an email local part is harmless here.
   */
  accountByEmail: (email: string) => {
    if (email === '') throw new Error('Invalid key part: email');
    return { GSI1PK: `EMAIL#${email.toLowerCase()}`, GSI1SK: 'ACCOUNT' };
  },

  /** GSI3: ROLE#{role} / {nameLower}#{userId} (AP3). */
  accountByRole: (role: Role, nameLower: string, userId: string) => ({
    GSI3PK: `ROLE#${role}`,
    // Names may legitimately contain '#'; strip it so the sort key stays parseable.
    GSI3SK: `${nameLower.replaceAll('#', '')}#${part(userId, 'userId')}`,
  }),

  /** AUDIT#{yyyy-mm-dd} / {auditId} (AP25). */
  audit: (atIso: string, auditId: string): PrimaryKey => ({
    PK: `AUDIT#${utcDate(atIso)}`,
    SK: part(auditId, 'auditId'),
  }),

  /** GSI1: ACTOR#{userId} / {auditId} (AP26). */
  auditByActor: (actorId: string, auditId: string) => ({
    GSI1PK: `ACTOR#${part(actorId, 'actorId')}`,
    GSI1SK: auditId,
  }),

  /** GSI2: ENTITY#{type}#{id} / {auditId} (AP27). */
  auditByEntity: (entityType: string, entityId: string, auditId: string) => ({
    GSI2PK: `ENTITY#${part(entityType, 'entityType')}#${part(entityId, 'entityId')}`,
    GSI2SK: auditId,
  }),

  /** FEED#{userId} / {changedAtISO}#{feedId} (AP24). */
  feed: (userId: string, changedAtIso: string, feedId: string): PrimaryKey => ({
    PK: `FEED#${part(userId, 'userId')}`,
    SK: `${changedAtIso}#${part(feedId, 'feedId')}`,
  }),
};
