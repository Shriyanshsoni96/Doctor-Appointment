'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import type { Role } from '@medicare/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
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
        <Alert>Your account has no role assigned. Please contact support.</Alert>
        <Button variant="secondary" onClick={() => void auth.signOut()}>
          Sign out
        </Button>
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
