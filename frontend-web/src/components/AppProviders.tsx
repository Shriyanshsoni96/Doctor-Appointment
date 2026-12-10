'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiProvider, createApiClient } from '@/lib/api/ApiProvider';
import { amplifyAuthClient, configureAmplify } from '@/lib/auth/amplify-auth-client';
import type { AuthClient } from '@/lib/auth/auth-client';
import { AuthProvider } from '@/lib/auth/AuthProvider';
import { readPublicConfig } from '@/lib/config';

const config = readPublicConfig();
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

const authClient = config ? amplifyAuthClient : unconfiguredAuthClient;
const apiClient = createApiClient(config?.apiUrl ?? 'http://localhost:0', authClient);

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
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider client={authClient}>
        <ApiProvider client={apiClient}>{children}</ApiProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
