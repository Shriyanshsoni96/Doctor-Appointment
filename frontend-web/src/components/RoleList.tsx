import { ROLES, type Role } from '@careloop/shared';

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  ADMIN: 'Manage doctors, patients, analytics and audit logs',
  DOCTOR: 'Manage availability, appointments and prescriptions',
  PATIENT: 'Book appointments, pay, upload reports and view prescriptions',
};

/** Lists the platform roles. Imports from @careloop/shared to prove the shared package wiring. */
export function RoleList() {
  return (
    <ul aria-label="Supported roles" className="grid gap-3 sm:grid-cols-3">
      {ROLES.map((role) => (
        <li key={role} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <p className="font-semibold">{role}</p>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{ROLE_DESCRIPTIONS[role]}</p>
        </li>
      ))}
    </ul>
  );
}
