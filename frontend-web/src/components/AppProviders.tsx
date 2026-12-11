'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { DemoBanner } from '@/components/demo/DemoBanner';
import { DEMO_MODE } from '@/demo/accounts';
import { DEMO_DB_KEY } from '@/demo/db';
import { demoAuthClient } from '@/demo/demo-auth-client';
import { DEMO_API_URL, demoFetch } from '@/demo/server';
import { ApiProvider, createApiClient } from '@/lib/api/ApiProvider';
import { amplifyAuthClient, configureAmplify } from '@/lib/auth/amplify-auth-client';
import type { AuthClient } from '@/lib/auth/auth-client';
import { AuthProvider } from '@/lib/auth/AuthProvider';
import { readPublicConfig } from '@/lib/config';

// Demo mode never talks to AWS, even when real configuration is present.
const config = DEMO_MODE ? null : readPublicConfig();
if (config) configureAmplify(config);

const notConfigured = (): Promise<never> =>
  Promise.reject(new Error('Sign-in is not configured for this deployment'));

/** Used when NEXT_PUBLIC_* values are missing: the app renders, sign-in explains the problem. */
const unconfiguredAuthClient: AuthClient = {
  signInWithPassword: notConfigured,
  signInWithEmailCode: notConfigured,
  confirmSignIn: notConfigured,
  signUp: notConfigured,
  confirmSignUp: notConfigured,
  resendSignUpCode: notConfigured,
  requestPasswordReset: notConfigured,
  confirmPasswordReset: notConfigured,
  getSession: () => Promise.resolve(null),
  refreshSession: () => Promise.resolve(null),
  getIdToken: () => Promise.resolve(null),
  signOut: () => Promise.resolve(),
};

const realAuthClient = config ? amplifyAuthClient : unconfiguredAuthClient;
const authClient = DEMO_MODE ? demoAuthClient : realAuthClient;
const apiClient = DEMO_MODE
  ? createApiClient(DEMO_API_URL, authClient, demoFetch)
  : createApiClient(config?.apiUrl ?? 'http://localhost:0', authClient);

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Private data: refetch on focus, never retry auth/validation failures.
          queries: { staleTime: 30_000, retry: 1 },
          mutations: { retry: false },
        },
      }),
  );

  // Demo mode: a change made in another tab (the doctor's, say) shows up here right away.
  useEffect(() => {
    if (!DEMO_MODE) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === DEMO_DB_KEY) void queryClient.invalidateQueries();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {DEMO_MODE ? <DemoBanner /> : null}
      <AuthProvider client={authClient}>
        <ApiProvider client={apiClient}>{children}</ApiProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
