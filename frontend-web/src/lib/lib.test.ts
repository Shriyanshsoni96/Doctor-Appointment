import { beforeEach, describe, expect, it, vi } from 'vitest';

const amplify = vi.hoisted(() => ({
  configure: vi.fn(),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signUp: vi.fn(),
  confirmSignUp: vi.fn(),
  resendSignUpCode: vi.fn(),
  resetPassword: vi.fn(),
  confirmResetPassword: vi.fn(),
  fetchAuthSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('aws-amplify', () => ({ Amplify: { configure: amplify.configure } }));
vi.mock('aws-amplify/auth', () => amplify);

import { amplifyAuthClient, configureAmplify, toSignInStep } from './auth/amplify-auth-client';
import { authErrorMessage } from './auth/errors';
import { HOME_FOR_ROLE, roleFromGroups } from './auth/roles';
import { codeSchema, newPasswordSchema, passwordSchema, signUpFormSchema } from './auth/schemas';
import { readPublicConfig } from './config';
import { buildCsp } from './csp';
import { regionFromUserPoolId } from './region';

const config = {
  apiUrl: 'https://api.test/dev',
  region: 'ap-southeast-2',
  userPoolId: 'ap-southeast-2_AbC123',
  userPoolClientId: 'client123',
};

beforeEach(() => vi.clearAllMocks());

describe('readPublicConfig', () => {
  it('reads and validates NEXT_PUBLIC_* values (region comes from the pool id)', () => {
    expect(
      readPublicConfig({
        NEXT_PUBLIC_API_URL: config.apiUrl,
        NEXT_PUBLIC_USER_POOL_ID: config.userPoolId,
        NEXT_PUBLIC_USER_POOL_CLIENT_ID: config.userPoolClientId,
      }),
    ).toEqual(config);
  });

  it('returns null when configuration is missing or malformed', () => {
    expect(readPublicConfig({})).toBeNull();
    expect(
      readPublicConfig({
        NEXT_PUBLIC_API_URL: 'not a url',
        NEXT_PUBLIC_USER_POOL_ID: config.userPoolId,
        NEXT_PUBLIC_USER_POOL_CLIENT_ID: 'x',
      }),
    ).toBeNull();
  });

  it('takes the region from the user pool id, so it cannot contradict the pool', () => {
    expect(
      readPublicConfig({
        NEXT_PUBLIC_API_URL: config.apiUrl,
        NEXT_PUBLIC_AWS_REGION: 'ap-south-1',
        NEXT_PUBLIC_USER_POOL_ID: config.userPoolId,
        NEXT_PUBLIC_USER_POOL_CLIENT_ID: config.userPoolClientId,
      })?.region,
    ).toBe('ap-southeast-2');
    expect(regionFromUserPoolId('us-gov-west-1_AbC123')).toBe('us-gov-west-1');
    expect(regionFromUserPoolId('evil.example; script-src *_x')).toBeUndefined();
    expect(regionFromUserPoolId(undefined)).toBeUndefined();
  });

  it('reads process.env by default', () => {
    expect(readPublicConfig()).toBeNull();
  });
});

describe('roles', () => {
  it('requires exactly one CareLoop role group (same rule as the backend)', () => {
    expect(roleFromGroups(['PATIENT'])).toBe('PATIENT');
    expect(roleFromGroups(['DOCTOR', 'some-other-group'])).toBe('DOCTOR');
    expect(roleFromGroups(['PATIENT', 'ADMIN'])).toBeNull();
    expect(roleFromGroups([])).toBeNull();
    expect(roleFromGroups(undefined)).toBeNull();
    expect(roleFromGroups('ADMIN')).toBeNull();
  });

  it('maps each role to its home', () => {
    expect(HOME_FOR_ROLE).toEqual({ PATIENT: '/patient', DOCTOR: '/doctor', ADMIN: '/admin' });
  });
});

describe('authErrorMessage', () => {
  const named = (name: string) => Object.assign(new Error('x'), { name });

  it('maps Cognito errors to friendly text', () => {
    expect(authErrorMessage(named('CodeMismatchException'))).toMatch(/code is not correct/);
    expect(authErrorMessage(named('LimitExceededException'))).toMatch(/Too many attempts/);
  });

  it('never confirms whether an email is registered', () => {
    expect(authErrorMessage(named('UsernameExistsException'))).not.toMatch(/already registered/i);
    expect(authErrorMessage(named('UserNotFoundException'))).toBe('Incorrect email or password.');
  });

  it('falls back to a generic message', () => {
    expect(authErrorMessage(new Error('boom'))).toBe('Something went wrong. Please try again.');
    expect(authErrorMessage('weird')).toBe('Something went wrong. Please try again.');
  });
});

describe('form schemas (UI hints; Cognito is authoritative)', () => {
  it.each([
    ['short', 'Aa1!'],
    ['no upper', 'abcdefg1!'],
    ['no lower', 'ABCDEFG1!'],
    ['no number', 'Abcdefgh!'],
    ['no symbol', 'Abcdefg12'],
  ])('rejects a weak password (%s)', (_label, password) => {
    expect(passwordSchema.safeParse(password).success).toBe(false);
  });

  it('accepts a password that meets the Cognito policy', () => {
    expect(passwordSchema.safeParse('Str0ng!Pass').success).toBe(true);
  });

  it('requires matching passwords and turns a blank phone into undefined', () => {
    const base = {
      name: 'Riya Shah',
      email: 'riya@example.com',
      phone: '  ',
      password: 'Str0ng!Pass',
    };
    expect(signUpFormSchema.safeParse({ ...base, confirmPassword: 'other' }).success).toBe(false);
    const ok = signUpFormSchema.parse({ ...base, confirmPassword: 'Str0ng!Pass' });
    expect(ok.phone).toBeUndefined();
    expect(
      signUpFormSchema.safeParse({ ...base, phone: '98123', confirmPassword: 'Str0ng!Pass' })
        .success,
    ).toBe(false);
    expect(
      newPasswordSchema.safeParse({ password: 'Str0ng!Pass', confirmPassword: 'x' }).success,
    ).toBe(false);
  });

  it('accepts 6–8 digit codes only', () => {
    expect(codeSchema.safeParse(' 123456 ').success).toBe(true);
    expect(codeSchema.safeParse('12345').success).toBe(false);
    expect(codeSchema.safeParse('12a456').success).toBe(false);
  });
});

describe('buildCsp', () => {
  it('limits connections to the API, WebSocket and Cognito origins', () => {
    const csp = buildCsp({
      apiUrl: 'https://abc.execute-api.ap-southeast-2.amazonaws.com/dev',
      wsUrl: 'wss://ws.execute-api.ap-southeast-2.amazonaws.com/dev',
      region: 'ap-southeast-2',
      dev: false,
    });
    expect(csp).toContain(
      "connect-src 'self' https://abc.execute-api.ap-southeast-2.amazonaws.com wss://ws.execute-api.ap-southeast-2.amazonaws.com https://cognito-idp.ap-southeast-2.amazonaws.com",
    );
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain(' ws:');
  });

  it('allows eval and hot-reload websockets only in development', () => {
    const csp = buildCsp({ region: 'ap-southeast-2', dev: true });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain(' ws:');
  });

  it('ignores invalid URLs', () => {
    expect(buildCsp({ apiUrl: 'nope', region: 'ap-southeast-2', dev: false })).toContain(
      "connect-src 'self' https://cognito-idp",
    );
  });
});

describe('Amplify auth client', () => {
  const step = (signInStep: string) => ({
    isSignedIn: signInStep === 'DONE',
    nextStep: { signInStep },
  });

  it('configures Cognito with email login and email OTP', () => {
    configureAmplify(config);
    expect(amplify.configure).toHaveBeenCalledWith({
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
  });

  it.each([
    ['DONE', 'DONE'],
    ['CONFIRM_SIGN_IN_WITH_EMAIL_CODE', 'CONFIRM_EMAIL_CODE'],
    ['CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED', 'NEW_PASSWORD_REQUIRED'],
    ['CONFIRM_SIGN_UP', 'CONFIRM_SIGN_UP'],
    ['RESET_PASSWORD', 'RESET_PASSWORD'],
  ])('maps %s to %s', (amplifyStep, ours) => {
    expect(toSignInStep(step(amplifyStep) as never)).toBe(ours);
  });

  it('rejects steps the app does not support (e.g. MFA)', () => {
    expect(() => toSignInStep(step('CONFIRM_SIGN_IN_WITH_TOTP_CODE') as never)).toThrow(
      /Unsupported/,
    );
  });

  it('password sign-in uses SRP; email code uses USER_AUTH + EMAIL_OTP', async () => {
    amplify.signIn.mockResolvedValue(step('DONE'));
    await amplifyAuthClient.signInWithPassword('a@x.com', 'pw');
    expect(amplify.signIn).toHaveBeenLastCalledWith({ username: 'a@x.com', password: 'pw' });

    amplify.signIn.mockResolvedValue(step('CONFIRM_SIGN_IN_WITH_EMAIL_CODE'));
    expect(await amplifyAuthClient.signInWithEmailCode('a@x.com')).toBe('CONFIRM_EMAIL_CODE');
    expect(amplify.signIn).toHaveBeenLastCalledWith({
      username: 'a@x.com',
      options: { authFlowType: 'USER_AUTH', preferredChallenge: 'EMAIL_OTP' },
    });

    amplify.confirmSignIn.mockResolvedValue(step('DONE'));
    expect(await amplifyAuthClient.confirmSignIn('123456')).toBe('DONE');
    expect(amplify.confirmSignIn).toHaveBeenCalledWith({ challengeResponse: '123456' });
  });

  it('sign-up sends name and optional phone as Cognito attributes', async () => {
    amplify.signUp.mockResolvedValue({ nextStep: { signUpStep: 'CONFIRM_SIGN_UP' } });
    expect(
      await amplifyAuthClient.signUp({
        email: 'a@x.com',
        password: 'pw',
        name: 'A B',
        phone: '+919812345678',
      }),
    ).toBe('CONFIRM_SIGN_UP');
    expect(amplify.signUp).toHaveBeenCalledWith({
      username: 'a@x.com',
      password: 'pw',
      options: { userAttributes: { email: 'a@x.com', name: 'A B', phone_number: '+919812345678' } },
    });

    amplify.signUp.mockResolvedValue({ nextStep: { signUpStep: 'DONE' } });
    expect(await amplifyAuthClient.signUp({ email: 'a@x.com', password: 'pw', name: 'A B' })).toBe(
      'DONE',
    );
    expect(amplify.signUp).toHaveBeenLastCalledWith({
      username: 'a@x.com',
      password: 'pw',
      options: { userAttributes: { email: 'a@x.com', name: 'A B' } },
    });
  });

  it('passes confirmation, resend and reset calls through', async () => {
    await amplifyAuthClient.confirmSignUp('a@x.com', '123456');
    expect(amplify.confirmSignUp).toHaveBeenCalledWith({
      username: 'a@x.com',
      confirmationCode: '123456',
    });
    await amplifyAuthClient.resendSignUpCode('a@x.com');
    expect(amplify.resendSignUpCode).toHaveBeenCalledWith({ username: 'a@x.com' });
    await amplifyAuthClient.requestPasswordReset('a@x.com');
    expect(amplify.resetPassword).toHaveBeenCalledWith({ username: 'a@x.com' });
    await amplifyAuthClient.confirmPasswordReset('a@x.com', '123456', 'New!Pass1');
    expect(amplify.confirmResetPassword).toHaveBeenCalledWith({
      username: 'a@x.com',
      confirmationCode: '123456',
      newPassword: 'New!Pass1',
    });
    await amplifyAuthClient.signOut();
    expect(amplify.signOut).toHaveBeenCalled();
  });

  it('builds the session from the ID token claims', async () => {
    amplify.fetchAuthSession.mockResolvedValue({
      tokens: {
        idToken: {
          payload: { sub: 'u1', email: 'a@x.com', 'cognito:groups': ['DOCTOR'] },
          toString: () => 'jwt',
        },
      },
    });
    expect(await amplifyAuthClient.getSession()).toEqual({
      userId: 'u1',
      email: 'a@x.com',
      role: 'DOCTOR',
    });
    expect(await amplifyAuthClient.getIdToken()).toBe('jwt');

    amplify.fetchAuthSession.mockResolvedValue({
      tokens: { idToken: { payload: { sub: 'u1', email: 42 }, toString: () => 'jwt' } },
    });
    expect(await amplifyAuthClient.getSession()).toEqual({
      userId: 'u1',
      email: undefined,
      role: null,
    });
  });

  it('refreshSession forces new tokens and reports a failed refresh', async () => {
    amplify.fetchAuthSession.mockResolvedValue({
      tokens: { idToken: { payload: { sub: 'u1', 'cognito:groups': ['PATIENT'] } } },
    });
    expect(await amplifyAuthClient.refreshSession()).toMatchObject({ role: 'PATIENT' });
    expect(amplify.fetchAuthSession).toHaveBeenLastCalledWith({ forceRefresh: true });
    await amplifyAuthClient.getSession();
    expect(amplify.fetchAuthSession).toHaveBeenLastCalledWith({ forceRefresh: false });

    amplify.fetchAuthSession.mockRejectedValue(new Error('offline'));
    await expect(amplifyAuthClient.refreshSession()).rejects.toThrow('offline');
  });

  it('returns no session or token when signed out', async () => {
    amplify.fetchAuthSession.mockResolvedValue({});
    expect(await amplifyAuthClient.getSession()).toBeNull();
    expect(await amplifyAuthClient.getIdToken()).toBeNull();
  });
});
