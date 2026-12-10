import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { ApiClient } from '@medicare/shared';
import { ApiProvider } from '@/lib/api/ApiProvider';
import type { AuthClient, Session } from '@/lib/auth/auth-client';
import { AuthProvider } from '@/lib/auth/AuthProvider';
import { routerMock } from './router';

export const API_URL = 'https://api.test/dev';
export const ID_TOKEN = 'header.payload.signature';

export type FakeAuthClient = { [K in keyof AuthClient]: ReturnType<typeof vi.fn<AuthClient[K]>> };

/** Every method is a vi.fn with a harmless default; override per test. */
export function fakeAuthClient(session: Session | null = null): FakeAuthClient {
  return {
    signInWithPassword: vi.fn<AuthClient['signInWithPassword']>().mockResolvedValue('DONE'),
    signInWithEmailCode: vi
      .fn<AuthClient['signInWithEmailCode']>()
      .mockResolvedValue('CONFIRM_EMAIL_CODE'),
    confirmSignIn: vi.fn<AuthClient['confirmSignIn']>().mockResolvedValue('DONE'),
    signUp: vi.fn<AuthClient['signUp']>().mockResolvedValue('CONFIRM_SIGN_UP'),
    confirmSignUp: vi.fn<AuthClient['confirmSignUp']>().mockResolvedValue(undefined),
    resendSignUpCode: vi.fn<AuthClient['resendSignUpCode']>().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn<AuthClient['requestPasswordReset']>().mockResolvedValue(undefined),
    confirmPasswordReset: vi.fn<AuthClient['confirmPasswordReset']>().mockResolvedValue(undefined),
    getSession: vi.fn<AuthClient['getSession']>().mockResolvedValue(session),
    refreshSession: vi.fn<AuthClient['refreshSession']>().mockResolvedValue(session),
    getIdToken: vi.fn<AuthClient['getIdToken']>().mockResolvedValue(session ? ID_TOKEN : null),
    signOut: vi.fn<AuthClient['signOut']>().mockResolvedValue(undefined),
  };
}

export function authError(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function renderWithProviders(
  ui: React.ReactElement,
  options: { auth?: FakeAuthClient; fetchImpl?: typeof fetch } = {},
) {
  const auth = options.auth ?? fakeAuthClient();
  const fetchImpl =
    options.fetchImpl ?? vi.fn<typeof fetch>().mockRejectedValue(new Error('no network in tests'));
  const api = new ApiClient({ baseUrl: API_URL, getIdToken: () => auth.getIdToken(), fetchImpl });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const user = userEvent.setup();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider client={auth}>
        <ApiProvider client={api}>{ui}</ApiProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { ...view, user, auth, router: routerMock, queryClient, fetchImpl };
}
