'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import type { Role } from '@careloop/shared';
import { CompleteSignUp } from '@/components/auth/CompleteSignUp';
import { useAuth } from '@/lib/auth/AuthProvider';
import { HOME_FOR_ROLE } from '@/lib/auth/roles';

/**
 * Client-side route guard — a UX convenience only. Every API call is authorized by the
 * backend (token + role + active account), so bypassing this guard reveals no data.
 */
export function RequireRole({
  roles,
  children,
}: {
  roles: readonly Role[];
  children: React.ReactNode;
}) {
  const auth = useAuth();
  const router = useRouter();
  const role = auth.session?.role ?? null;
  const allowed = auth.status === 'signedIn' && role !== null && roles.includes(role);

  useEffect(() => {
    if (auth.status === 'signedOut') router.replace('/sign-in');
    else if (auth.status === 'signedIn' && role && !roles.includes(role)) {
      router.replace(HOME_FOR_ROLE[role]);
    }
  }, [auth.status, role, roles, router]);

  if (auth.status === 'signedIn' && role === null) {
    return (
      <main className="mx-auto flex max-w-md flex-col gap-4 px-6 py-16">
        <CompleteSignUp />
      </main>
    );
  }
  if (!allowed) {
    return (
      <p role="status" className="px-6 py-16 text-center text-zinc-500">
        Loading…
      </p>
    );
  }
  return children;
}
