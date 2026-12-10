import { screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Role } from '@medicare/shared';
import {
  API_URL,
  authError,
  fakeAuthClient,
  jsonResponse,
  renderWithProviders,
} from '@/test-utils/render';
import { RequireRole } from './RequireRole';
import { SignInForm } from './SignInForm';
import { SignUpForm } from './SignUpForm';

const withRole = (role: Role | null) => ({ userId: 'u1', email: 'riya@example.com', role });
const ok = () => jsonResponse(200, { data: {} });
const failure = (status: number, code: string, details?: unknown) =>
  jsonResponse(status, { error: { code, message: `server: ${code}`, details, requestId: 'r' } });

/** A signed-in user without a role opening a patient page. */
function renderPatientPage(...responses: (Response | Error)[]) {
  const auth = fakeAuthClient(withRole(null));
  auth.refreshSession.mockResolvedValue(withRole('PATIENT'));
  const fetchImpl = vi.fn<typeof fetch>();
  for (const response of responses) {
    if (response instanceof Error) fetchImpl.mockRejectedValueOnce(response);
    else fetchImpl.mockResolvedValueOnce(response);
  }
  const view = renderWithProviders(
    <StrictMode>
      <RequireRole roles={['PATIENT']}>
        <p>private</p>
      </RequireRole>
    </StrictMode>,
    { auth, fetchImpl },
  );
  const bodies = () =>
    fetchImpl.mock.calls.map(([, init]) => JSON.parse(init?.body as string) as unknown);
  return { ...view, auth, fetchImpl, bodies };
}

describe('CompleteSignUp', () => {
  it('finishes the setup once, renews the tokens and shows the page', async () => {
    const { auth, fetchImpl } = renderPatientPage(ok());
    expect(await screen.findByText('private')).toBeInTheDocument();
    expect(fetchImpl).toHaveBeenCalledTimes(1); // also in StrictMode, which runs effects twice
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${API_URL}/me/complete-sign-up`);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(auth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('never calls the endpoint for a user who has a role', async () => {
    const { fetchImpl } = renderWithProviders(
      <RequireRole roles={['PATIENT']}>
        <p>private</p>
      </RequireRole>,
      { auth: fakeAuthClient(withRole('PATIENT')) },
    );
    expect(await screen.findByText('private')).toBeInTheDocument();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('runs right after sign-in and then redirects to the role’s home', async () => {
    const auth = fakeAuthClient();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(ok());
    const { user, router } = renderWithProviders(<SignInForm />, { auth, fetchImpl });
    auth.getSession.mockResolvedValue(withRole(null));
    auth.refreshSession.mockResolvedValue(withRole('PATIENT'));
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/patient'));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a server error', () => failure(500, 'INTERNAL_ERROR')],
    ['a network error', () => new TypeError('offline')],
  ])('offers "Try again" after %s, without looping', async (_label, first) => {
    const { user, fetchImpl } = renderPatientPage(first(), ok());
    expect(await screen.findByRole('alert')).toHaveTextContent('Please try again');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('private')).toBeInTheDocument();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('keeps the user signed in when the token refresh fails, and recovers on retry', async () => {
    const { user, auth, router } = renderPatientPage(ok(), ok());
    auth.refreshSession.mockReset();
    auth.refreshSession
      .mockRejectedValueOnce(authError('NetworkError'))
      .mockResolvedValue(withRole('PATIENT'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please try again');
    expect(router.replace).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('private')).toBeInTheDocument();
  });

  it('goes to sign-in when the refresh shows that the session has ended', async () => {
    const { auth, router } = renderPatientPage(ok());
    auth.refreshSession.mockReset();
    auth.refreshSession.mockResolvedValue(null);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/sign-in'));
    expect(screen.queryByText('private')).not.toBeInTheDocument();
  });

  it('asks for a new sign-in when the refreshed tokens still have no role', async () => {
    const { auth, fetchImpl } = renderPatientPage(ok());
    auth.refreshSession.mockReset();
    auth.refreshSession.mockResolvedValue(withRole(null));
    expect(await screen.findByRole('alert')).toHaveTextContent('sign out and sign in again');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    [403, 'FORBIDDEN', 'server: FORBIDDEN'],
    [403, 'ACCOUNT_DISABLED', 'server: ACCOUNT_DISABLED'],
    [401, 'UNAUTHENTICATED', 'session has ended'],
  ])('%s %s is final: only sign-out is offered', async (status, code, text) => {
    const { user, auth } = renderPatientPage(failure(status, code));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(auth.refreshSession).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('asks only for the details the server could not store', async () => {
    const { user, bodies } = renderPatientPage(
      failure(400, 'VALIDATION_ERROR', [{ path: 'name', issue: 'Too small' }]),
      ok(),
    );
    const name = await screen.findByLabelText('Full name');
    expect(screen.queryByLabelText('Mobile number (optional)')).not.toBeInTheDocument();

    await user.type(name, 'A');
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(name).toHaveAttribute('aria-invalid', 'true'));
    await user.type(name, 'sha Rao');
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByText('private')).toBeInTheDocument();
    expect(bodies()).toEqual([{}, { name: 'Asha Rao' }]);
  });

  it('sends an empty phone as an explicit "none", and keeps corrections on retry', async () => {
    const { user, bodies } = renderPatientPage(
      failure(400, 'VALIDATION_ERROR', [
        { path: 'name', issue: 'Too small' },
        { path: 'phone', issue: 'Invalid' },
      ]),
      new TypeError('offline'),
      ok(),
    );
    await user.type(await screen.findByLabelText('Full name'), 'Asha Rao');
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('private')).toBeInTheDocument();
    const corrected = { name: 'Asha Rao', phone: null };
    expect(bodies()).toEqual([{}, corrected, corrected]);
  });

  it('shows the general message when the problem is not something the user can correct', async () => {
    renderPatientPage(failure(400, 'VALIDATION_ERROR', [{ path: 'email', issue: 'Invalid' }]));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please try again');
  });
});

describe('SignUpForm when the account setup is interrupted', () => {
  async function confirmWith(errorName: string) {
    const auth = fakeAuthClient();
    auth.confirmSignUp.mockRejectedValue(authError(errorName));
    const { user } = renderWithProviders(<SignUpForm />, { auth });
    await user.click(screen.getByRole('button', { name: 'I have a code' }));
    await user.type(screen.getByLabelText('Email'), 'riya@example.com');
    await user.type(screen.getByLabelText('Confirmation code'), '654321');
    await user.click(screen.getByRole('button', { name: 'Confirm email' }));
  }

  it.each([
    'UserLambdaValidationException',
    'UnexpectedLambdaException',
    'InvalidLambdaResponseException',
  ])('%s: says the email is confirmed and leads to sign-in', async (name) => {
    await confirmWith(name);
    expect(await screen.findByText(/Your email is confirmed\. Sign in to finish/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByText(/account is ready/)).not.toBeInTheDocument();
  });

  it('does not blame the password when a code is entered for a confirmed user', async () => {
    await confirmWith('NotAuthorizedException');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('If you have already confirmed your email, sign in instead');
    expect(alert).not.toHaveTextContent('password');
  });
});
