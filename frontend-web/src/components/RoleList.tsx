import type { Role } from '@careloop/shared';

const ROLE_TEXT: Record<Role, { title: string; text: string }> = {
  PATIENT: {
    title: 'Patients',
    text: 'Find a doctor, book and pay, upload reports and read prescriptions.',
  },
  DOCTOR: {
    title: 'Doctors',
    text: 'Set your hours, answer requests, open shared reports and write prescriptions.',
  },
  ADMIN: {
    title: 'Admins',
    text: 'Manage users, follow payments and refunds, and check the audit log.',
  },
};

/** What each role can do, on the landing page. */
export function RoleList() {
  return (
    <ul aria-label="Supported roles" className="grid gap-4 sm:grid-cols-3">
      {Object.values(ROLE_TEXT).map(({ title, text }) => (
        <li
          key={title}
          className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
        >
          <p className="font-semibold">{title}</p>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{text}</p>
        </li>
      ))}
    </ul>
  );
}
