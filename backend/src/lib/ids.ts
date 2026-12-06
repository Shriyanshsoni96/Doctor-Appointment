import { ulid } from 'ulid';

/**
 * New entity id (ULID: 26 chars, time-sortable).
 * IDs are identifiers only — never secrets or proof of access (DATABASE.md §2.1).
 */
export function newId(): string {
  return ulid();
}
