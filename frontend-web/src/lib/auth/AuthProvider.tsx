'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthClient, Session } from './auth-client';

type AuthStatus =
  | { status: 'loading'; session: null }
  | { status: 'signedOut'; session: null }
  | { status: 'signedIn'; session: Session };

export type AuthContextValue = AuthStatus & {
  client: AuthClient;
  /** Re-reads the session (after sign-in) and returns it. */
  refresh: () => Promise<Session | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const toStatus = (session: Session | null): AuthStatus =>
  session ? { status: 'signedIn', session } : { status: 'signedOut', session: null };

export function AuthProvider({
  client,
  children,
}: {
  client: AuthClient;
  children: React.ReactNode;
}) {
  const [state, setState] = useState<AuthStatus>({ status: 'loading', session: null });

  const refresh = useCallback(async () => {
    const session = await client.getSession().catch(() => null);
    setState(toStatus(session));
    return session;
  }, [client]);

  const signOut = useCallback(async () => {
    await client.signOut();
    setState({ status: 'signedOut', session: null });
  }, [client]);

  // Initial session load (Amplify reads its stored tokens asynchronously).
  useEffect(() => {
    let active = true;
    void client
      .getSession()
      .catch(() => null)
      .then((session) => {
        if (active) setState(toStatus(session));
      });
    return () => {
      active = false;
    };
  }, [client]);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, client, refresh, signOut }),
    [state, client, refresh, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
