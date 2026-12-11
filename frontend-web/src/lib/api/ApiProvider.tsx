'use client';

import { createContext, useContext } from 'react';
import { ApiClient } from '@careloop/shared';
import type { AuthClient } from '../auth/auth-client';

/** The shared typed client (auth header, error parsing, paging) — one instance per app. */
const ApiContext = createContext<ApiClient | null>(null);

export function createApiClient(
  baseUrl: string,
  auth: AuthClient,
  fetchImpl?: typeof fetch,
): ApiClient {
  return new ApiClient({ baseUrl, getIdToken: () => auth.getIdToken(), fetchImpl });
}

export function ApiProvider({
  client,
  children,
}: {
  client: ApiClient;
  children: React.ReactNode;
}) {
  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (!client) throw new Error('useApi must be used inside <ApiProvider>');
  return client;
}
