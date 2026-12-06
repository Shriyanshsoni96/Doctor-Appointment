import type { Role } from '@medicare/shared';
import { forbidden, notFound } from '../lib/app-error.js';
import type { AuthContext } from './auth.js';

/**
 * Role-based access control (step 1 of 2).
 * Every route declares which roles may call it; anything else is 403.
 */
export function requireRole(auth: AuthContext, allowed: readonly Role[]): void {
  if (!allowed.includes(auth.role)) throw forbidden();
}

/**
 * Ownership check (step 2 of 2), used by domain services after loading a record,
 * e.g. `assertOwnership(appointment.patientId === auth.userId, 'Appointment')`.
 *
 * Fails with 404 — not 403 — so callers cannot discover that someone else's
 * record exists by guessing IDs (DATABASE.md §2.1).
 */
export function assertOwnership(condition: boolean, resource: string): asserts condition {
  if (!condition) throw notFound(resource);
}

/** Narrows a possibly-missing record, failing with 404. */
export function assertFound<T>(value: T | null | undefined, resource: string): T {
  if (value === null || value === undefined) throw notFound(resource);
  return value;
}
