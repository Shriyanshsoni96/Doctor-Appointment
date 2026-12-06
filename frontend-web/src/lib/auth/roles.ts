import { isRole, type Role } from '@medicare/shared';

/** Landing page per role after sign-in. */
export const HOME_FOR_ROLE: Record<Role, string> = {
  PATIENT: '/patient',
  DOCTOR: '/doctor',
  ADMIN: '/admin',
};

/**
 * Same rule as the backend (middleware/auth.ts): exactly one MEDICARE role group.
 * UI only — the API enforces roles on every request.
 */
export function roleFromGroups(groups: unknown): Role | null {
  if (!Array.isArray(groups)) return null;
  const roles = groups.filter(isRole);
  return roles.length === 1 ? (roles[0] ?? null) : null;
}
