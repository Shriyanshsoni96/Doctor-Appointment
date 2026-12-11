'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Role } from '@careloop/shared';
import { RequireRole } from '@/components/auth/RequireRole';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/lib/auth/AuthProvider';
import { HOME_FOR_ROLE } from '@/lib/auth/roles';

const ROLE_LABEL: Record<Role, string> = { PATIENT: 'Patient', DOCTOR: 'Doctor', ADMIN: 'Admin' };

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
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-10">
        {children}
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
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <nav aria-label="Main" className="mx-auto flex max-w-5xl items-center gap-6 px-6 py-3">
        <Link
          href={role ? HOME_FOR_ROLE[role] : '/'}
          className="font-semibold tracking-widest text-teal-700 dark:text-teal-400"
        >
          CareLoop
        </Link>
        {role ? (
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800 dark:bg-teal-950 dark:text-teal-200">
            {ROLE_LABEL[role]}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-4">
          <Link href="/account" className="text-sm hover:underline">
            Account
          </Link>
          <Button variant="secondary" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </nav>
    </header>
  );
}
