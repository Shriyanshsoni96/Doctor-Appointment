import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { authError, fakeAuthClient, renderWithProviders } from '@/test-utils/render';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { SignInForm } from './SignInForm';
import { SignUpForm } from './SignUpForm';

const patientSession = { userId: 'u1', email: 'riya@example.com', role: 'PATIENT' as const };

describe('SignInForm', () => {
  it('password sign-in → refreshes the session → goes to the role home', async () => {
    const auth = fakeAuthClient(null);
    const { user, router } = renderWithProviders(<SignInForm />, { auth });
    await waitFor(() => expect(auth.getSession).toHaveBeenCalled());
    auth.getSession.mockResolvedValue(patientSession);

    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.type(screen.getByLabelText('Password'), 'Str0ng!Pass');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(auth.signInWithPassword).toHaveBeenCalledWith('riya@example.com', 'Str0ng!Pass');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/patient'));
  });

  it('validates input before calling Cognito', async () => {
    const auth = fakeAuthClient();
    const { user } = renderWithProviders(<SignInForm />, { auth });
    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter your password')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('shows a friendly error for wrong credentials', async () => {
    const auth = fakeAuthClient();
    auth.signInWithPassword.mockRejectedValue(authError('NotAuthorizedException'));
    const { user } = renderWithProviders(<SignInForm />, { auth });
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password');
  });

  it('passwordless: requests an email code, then verifies it', async () => {
    const auth = fakeAuthClient();
    const { user, router } = renderWithProviders(<SignInForm />, { auth });
    await user.click(screen.getByRole('button', { name: 'Email code' }));
    expect(screen.getByRole('button', { name: 'Email code' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));

    expect(auth.signInWithEmailCode).toHaveBeenCalledWith('riya@example.com');
    auth.getSession.mockResolvedValue(patientSession);
    await user.type(await screen.findByLabelText('Sign-in code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    expect(auth.confirmSignIn).toHaveBeenCalledWith('123456');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/patient'));
  });

  it('invited user: sets a permanent password on first sign-in', async () => {
    const auth = fakeAuthClient();
    auth.signInWithPassword.mockResolvedValue('NEW_PASSWORD_REQUIRED');
    const { user } = renderWithProviders(<SignInForm />, { auth });
    await user.type(screen.getByLabelText('Email'), 'admin@example.com');
    await user.type(screen.getByLabelText('Password'), 'Temp#1234');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await user.type(await screen.findByLabelText('New password'), 'N3w!Password');
    await user.type(screen.getByLabelText('Confirm new password'), 'N3w!Password');
    await user.click(screen.getByRole('button', { name: 'Set password and sign in' }));
    expect(auth.confirmSignIn).toHaveBeenCalledWith('N3w!Password');
  });

  it.each([
    ['CONFIRM_SIGN_UP', 'Please confirm your email address first'],
    ['RESET_PASSWORD', 'A password reset is required'],
  ] as const)('explains the %s step', async (step, text) => {
    const auth = fakeAuthClient();
    auth.signInWithPassword.mockResolvedValue(step);
    const { user } = renderWithProviders(<SignInForm />, { auth });
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
  });

  it('reports a signed-in account that has no role', async () => {
    const auth = fakeAuthClient();
    const { user, router } = renderWithProviders(<SignInForm />, { auth });
    auth.getSession.mockResolvedValue({ userId: 'u1', email: undefined, role: null });
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('no role');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('redirects an already signed-in user', async () => {
    const { router } = renderWithProviders(<SignInForm />, {
      auth: fakeAuthClient({ ...patientSession, role: 'DOCTOR' }),
    });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/doctor'));
  });
});

describe('SignUpForm', () => {
  async function fillDetails(user: ReturnType<typeof renderWithProviders>['user'], phone = '') {
    await user.type(screen.getByLabelText('Full name'), 'Riya Shah');
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    if (phone) await user.type(screen.getByLabelText('Mobile number (optional)'), phone);
    await user.type(screen.getByLabelText('Password'), 'Str0ng!Pass');
    await user.type(screen.getByLabelText('Confirm password'), 'Str0ng!Pass');
  }

  it('signs up, confirms the email code, and shows success', async () => {
    const auth = fakeAuthClient();
    const { user } = renderWithProviders(<SignUpForm />, { auth });
    await fillDetails(user, '+919812345678');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'riya@example.com',
      password: 'Str0ng!Pass',
      name: 'Riya Shah',
      phone: '+919812345678',
    });
    expect(
      await screen.findByText(/We emailed a 6-digit code to riya@example.com/),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Confirmation code'), '654321');
    await user.click(screen.getByRole('button', { name: 'Confirm email' }));

    expect(auth.confirmSignUp).toHaveBeenCalledWith('riya@example.com', '654321');
    expect(await screen.findByText(/patient account is ready/)).toBeInTheDocument();
  });

  it('omits a blank phone number', async () => {
    const auth = fakeAuthClient();
    const { user } = renderWithProviders(<SignUpForm />, { auth });
    await fillDetails(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(auth.signUp).toHaveBeenCalled());
    expect(auth.signUp.mock.calls[0]?.[0].phone).toBeUndefined();
  });

  it('shows field errors and does not call Cognito', async () => {
    const auth = fakeAuthClient();
    const { user } = renderWithProviders(<SignUpForm />, { auth });
    await user.type(screen.getByLabelText('Full name'), 'R');
    await user.type(screen.getByLabelText('Mobile number (optional)'), '98123');
    await user.type(screen.getByLabelText('Password'), 'weak');
    await user.type(screen.getByLabelText('Confirm password'), 'other');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('At least 8 characters')).toBeInTheDocument();
    expect(screen.getByLabelText('Mobile number (optional)')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('shows a non-revealing message when sign-up fails', async () => {
    const auth = fakeAuthClient();
    auth.signUp.mockRejectedValue(authError('UsernameExistsException'));
    const { user } = renderWithProviders(<SignUpForm />, { auth });
    await fillDetails(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Try signing in instead');
  });

  it('"I have a code" path, resend, and wrong code', async () => {
    const auth = fakeAuthClient();
    auth.confirmSignUp.mockRejectedValue(authError('CodeMismatchException'));
    const { user } = renderWithProviders(<SignUpForm />, { auth });
    await user.click(screen.getByRole('button', { name: 'I have a code' }));

    await user.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(auth.resendSignUpCode).not.toHaveBeenCalled(); // email still empty → validation

    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(auth.resendSignUpCode).toHaveBeenCalledWith('riya@example.com');
    expect(await screen.findByText('A new code is on its way.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Confirmation code'), '111111');
    await user.click(screen.getByRole('button', { name: 'Confirm email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('code is not correct');
  });

  it('reports a resend failure', async () => {
    const auth = fakeAuthClient();
    auth.resendSignUpCode.mockRejectedValue(authError('LimitExceededException'));
    const { user } = renderWithProviders(<SignUpForm />, { auth });
    await user.click(screen.getByRole('button', { name: 'I have a code' }));
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts');
  });
});

describe('ForgotPasswordForm', () => {
  it('requests a code, then sets a new password', async () => {
    const auth = fakeAuthClient();
    const { user } = renderWithProviders(<ForgotPasswordForm />, { auth });
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset code' }));
    expect(auth.requestPasswordReset).toHaveBeenCalledWith('riya@example.com');

    expect(
      await screen.findByText(/If an account exists for riya@example.com/),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Reset code'), '123456');
    await user.type(screen.getByLabelText('New password'), 'N3w!Password');
    await user.type(screen.getByLabelText('Confirm new password'), 'N3w!Password');
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    expect(auth.confirmPasswordReset).toHaveBeenCalledWith(
      'riya@example.com',
      '123456',
      'N3w!Password',
    );
    expect(await screen.findByText(/Your password was changed/)).toBeInTheDocument();
  });

  it('shows errors from either step', async () => {
    const auth = fakeAuthClient();
    auth.requestPasswordReset.mockRejectedValueOnce(authError('LimitExceededException'));
    auth.confirmPasswordReset.mockRejectedValue(authError('ExpiredCodeException'));
    const { user } = renderWithProviders(<ForgotPasswordForm />, { auth });
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts');

    await user.click(screen.getByRole('button', { name: 'Send reset code' }));
    await user.type(await screen.findByLabelText('Reset code'), '123456');
    await user.type(screen.getByLabelText('New password'), 'N3w!Password');
    await user.type(screen.getByLabelText('Confirm new password'), 'N3w!Password');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('expired');
  });
});
