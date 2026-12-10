import type { Role } from '@medicare/shared';

/**
 * What the UI needs from authentication. The Amplify implementation lives in
 * amplify-auth-client.ts; tests use a fake. Cognito enforces every rule (password policy,
 * code expiry, throttling) — the UI only guides the user.
 */

/** Where a sign-in attempt stands after a call. */
export type SignInStep =
  | 'DONE'
  /** Passwordless: Cognito emailed a one-time code. */
  | 'CONFIRM_EMAIL_CODE'
  /** First sign-in of an invited user (admin, doctor): choose a permanent password. */
  | 'NEW_PASSWORD_REQUIRED'
  /** The account exists but its email was never confirmed. */
  | 'CONFIRM_SIGN_UP'
  /** An admin required a password reset. */
  | 'RESET_PASSWORD';

export interface SignUpInput {
  email: string;
  password: string;
  name: string;
  phone?: string | undefined;
}

export interface Session {
  userId: string;
  email: string | undefined;
  /** Exactly one MEDICARE role group, else null (the API would reject the token too). */
  role: Role | null;
}

export interface AuthClient {
  signInWithPassword(email: string, password: string): Promise<SignInStep>;
  signInWithEmailCode(email: string): Promise<SignInStep>;
  /** Answers the current challenge: the email code, or the new password. */
  confirmSignIn(response: string): Promise<SignInStep>;
  signUp(input: SignUpInput): Promise<'CONFIRM_SIGN_UP' | 'DONE'>;
  confirmSignUp(email: string, code: string): Promise<void>;
  resendSignUpCode(email: string): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  confirmPasswordReset(email: string, code: string, newPassword: string): Promise<void>;
  getSession(): Promise<Session | null>;
  /** Fetches new tokens even if the current ones are still valid (after a role was added). */
  refreshSession(): Promise<Session | null>;
  getIdToken(): Promise<string | null>;
  signOut(): Promise<void>;
}
