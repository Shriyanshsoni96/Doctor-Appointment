import { Amplify } from 'aws-amplify';
import {
  confirmResetPassword,
  confirmSignIn,
  confirmSignUp,
  fetchAuthSession,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
  type SignInOutput,
} from 'aws-amplify/auth';
import type { PublicConfig } from '../config';
import type { AuthClient, Session, SignInStep } from './auth-client';
import { roleFromGroups } from './roles';

/**
 * Amplify Auth v6 (auth category only — ARCHITECTURE §4). Tokens are held by Amplify in the
 * browser and sent to the API as a bearer token; no cookies, so no CSRF surface.
 */
export function configureAmplify(config: PublicConfig): void {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.userPoolId,
        userPoolClientId: config.userPoolClientId,
        loginWith: { email: true },
        signUpVerificationMethod: 'code',
        passwordless: { emailOtpEnabled: true },
      },
    },
  });
}

/** Maps Amplify's next step onto the steps this app supports; anything else is an error. */
export function toSignInStep(output: SignInOutput): SignInStep {
  switch (output.nextStep.signInStep) {
    case 'DONE':
      return 'DONE';
    case 'CONFIRM_SIGN_IN_WITH_EMAIL_CODE':
      return 'CONFIRM_EMAIL_CODE';
    case 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED':
      return 'NEW_PASSWORD_REQUIRED';
    case 'CONFIRM_SIGN_UP':
      return 'CONFIRM_SIGN_UP';
    case 'RESET_PASSWORD':
      return 'RESET_PASSWORD';
    default:
      throw new Error(`Unsupported sign-in step: ${output.nextStep.signInStep}`);
  }
}

async function readSession(forceRefresh: boolean): Promise<Session | null> {
  const { tokens } = await fetchAuthSession({ forceRefresh });
  const payload = tokens?.idToken?.payload;
  if (!payload?.sub) return null;
  return {
    userId: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    role: roleFromGroups(payload['cognito:groups']),
  };
}

export const amplifyAuthClient: AuthClient = {
  async signInWithPassword(email, password) {
    return toSignInStep(await signIn({ username: email, password }));
  },

  async signInWithEmailCode(email) {
    return toSignInStep(
      await signIn({
        username: email,
        options: { authFlowType: 'USER_AUTH', preferredChallenge: 'EMAIL_OTP' },
      }),
    );
  },

  async confirmSignIn(response) {
    return toSignInStep(await confirmSignIn({ challengeResponse: response }));
  },

  async signUp({ email, password, name, phone }) {
    const result = await signUp({
      username: email,
      password,
      options: {
        userAttributes: { email, name, ...(phone ? { phone_number: phone } : {}) },
      },
    });
    return result.nextStep.signUpStep === 'CONFIRM_SIGN_UP' ? 'CONFIRM_SIGN_UP' : 'DONE';
  },

  async confirmSignUp(email, code) {
    await confirmSignUp({ username: email, confirmationCode: code });
  },

  async resendSignUpCode(email) {
    await resendSignUpCode({ username: email });
  },

  async requestPasswordReset(email) {
    await resetPassword({ username: email });
  },

  async confirmPasswordReset(email, code, newPassword) {
    await confirmResetPassword({ username: email, confirmationCode: code, newPassword });
  },

  getSession: () => readSession(false),

  refreshSession: () => readSession(true),

  async getIdToken() {
    // Amplify refreshes expired tokens with the refresh token automatically.
    const { tokens } = await fetchAuthSession();
    return tokens?.idToken?.toString() ?? null;
  },

  async signOut() {
    await signOut();
  },
};
