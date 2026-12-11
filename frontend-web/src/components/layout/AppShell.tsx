'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense } from 'react';
import type { Role } from '@careloop/shared';
import { RequireRole } from '@/components/auth/RequireRole';
import { NotificationLink } from '@/components/layout/NotificationLink';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/lib/auth/AuthProvider';
import { HOME_FOR_ROLE } from '@/lib/auth/roles';

const ROLE_LABEL: Record<Role, string> = { PATIENT: 'Patient', DOCTOR: 'Doctor', ADMIN: 'Admin' };

const NAV: Record<Role, { href: string; label: string }[]> = {
  PATIENT: [
    { href: '/patient', label: 'Overview' },
    { href: '/patient/doctors', label: 'Find a doctor' },
    { href: '/patient/appointments', label: 'Appointments' },
    { href: '/patient/reports', label: 'Reports' },
    { href: '/patient/prescriptions', label: 'Prescriptions' },
    { href: '/patient/payments', label: 'Payments' },
  ],
  DOCTOR: [
    { href: '/doctor', label: 'Overview' },
    { href: '/doctor/appointments', label: 'Appointments' },
    { href: '/doctor/schedule', label: 'Schedule' },
    { href: '/doctor/prescriptions', label: 'Prescriptions' },
    { href: '/doctor/profile', label: 'Public profile' },
  ],
  ADMIN: [
    { href: '/admin', label: 'Overview' },
    { href: '/admin/users', label: 'Users' },
    { href: '/admin/appointments', label: 'Appointments' },
    { href: '/admin/payments', label: 'Payments' },
    { href: '/admin/audit', label: 'Audit log' },
  ],
};

/** Signed-in layout: role guard + header navigation. */
export function AppShell({
  roles,
  children,
}: {
  roles: readonly Role[];
  children: React.ReactNode;
}) {
  return (
    <RequireRole roles={roles}>
      <Header />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
        {/* Pages under a dynamic route read their id from the URL, which suspends. */}
        <Suspense>{children}</Suspense>
      </main>
    </RequireRole>
  );
}

function Header() {
  const auth = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const role = auth.session?.role;

  async function signOut() {
    await auth.signOut();
    // Drop all cached private data before leaving.
    queryClient.clear();
    router.replace('/sign-in');
  }

  return (
    <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3 sm:px-6">
        <Link
          href={role ? HOME_FOR_ROLE[role] : '/'}
          className="text-lg font-semibold tracking-tight text-teal-700 dark:text-teal-400"
        >
          CareLoop
        </Link>
        {role ? (
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800 dark:bg-teal-950 dark:text-teal-200">
            {ROLE_LABEL[role]}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-4">
          <NotificationLink />
          <Link href="/account" className="text-sm hover:underline">
            Account
          </Link>
          <Button variant="secondary" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </div>
      {role ? (
        <nav aria-label="Main" className="mx-auto max-w-6xl overflow-x-auto px-4 sm:px-6">
          <Suspense>
            <NavLinks role={role} />
          </Suspense>
        </nav>
      ) : null}
    </header>
  );
}

function NavLinks({ role }: { role: Role }) {
  const pathname = usePathname();
  return (
    <ul className="mt-2 flex gap-5">
      {NAV[role].map(({ href, label }) => {
        const active = href === HOME_FOR_ROLE[role] ? pathname === href : pathname.startsWith(href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`block border-b-2 py-2.5 text-sm whitespace-nowrap ${
                active
                  ? 'border-teal-700 font-medium text-teal-800 dark:border-teal-400 dark:text-teal-200'
                  : 'border-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
