import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Account } from '@careloop/shared';
import { useApi } from '@/lib/api/ApiProvider';
import { useAuth } from '@/lib/auth/AuthProvider';
import {
  API_URL,
  ID_TOKEN,
  fakeAuthClient,
  jsonResponse,
  renderWithProviders,
} from '@/test-utils/render';
import { AccountForm, ME_QUERY_KEY } from './account/AccountForm';
import { AppShell } from './layout/AppShell';
import { DashboardPlaceholder } from './layout/DashboardPlaceholder';

const patient = { userId: 'u1', email: 'riya@example.com', role: 'PATIENT' as const };

describe('AppShell / role guard (UI only; the API enforces roles)', () => {
  it('sends signed-out visitors to sign-in and renders nothing private', async () => {
    const { router } = renderWithProviders(
      <AppShell roles={['PATIENT']}>
        <p>private</p>
      </AppShell>,
      { auth: fakeAuthClient(null) },
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/sign-in'));
    expect(screen.queryByText('private')).not.toBeInTheDocument();
  });

  it('sends a user with another role to their own home', async () => {
    const { router } = renderWithProviders(
      <AppShell roles={['ADMIN']}>
        <p>admin only</p>
      </AppShell>,
      { auth: fakeAuthClient(patient) },
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/patient'));
    expect(screen.queryByText('admin only')).not.toBeInTheDocument();
  });

  it('renders the page with navigation for an allowed role, and signs out', async () => {
    const auth = fakeAuthClient(patient);
    const { user, router } = renderWithProviders(
      <AppShell roles={['PATIENT']}>
        <DashboardPlaceholder title="Patient dashboard" upcoming={['Book appointments']} />
      </AppShell>,
      { auth },
    );
    expect(await screen.findByRole('heading', { name: 'Patient dashboard' })).toBeInTheDocument();
    expect(screen.getByText('Patient')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CareLoop' })).toHaveAttribute('href', '/patient');
    expect(screen.getByText('Book appointments')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(auth.signOut).toHaveBeenCalled();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/sign-in'));
  });

  it('shows no private content to a user without a role, and offers sign-out', async () => {
    const auth = fakeAuthClient({ ...patient, role: null });
    const { user } = renderWithProviders(
      <AppShell roles={['PATIENT']}>
        <p>private</p>
      </AppShell>,
      { auth },
    );
    // The setup request fails here (no network in tests); see complete-sign-up.test.tsx.
    expect(await screen.findByRole('alert')).toHaveTextContent('could not finish setting up');
    expect(screen.queryByText('private')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('treats a failing session lookup as signed out', async () => {
    const auth = fakeAuthClient();
    auth.getSession.mockRejectedValue(new Error('storage error'));
    const { router } = renderWithProviders(<AppShell roles={['PATIENT']}>x</AppShell>, { auth });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/sign-in'));
  });

  it('hooks throw outside their providers', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useAuth())).toThrow(/AuthProvider/);
    expect(() => renderHook(() => useApi())).toThrow(/ApiProvider/);
  });
});

const account: Account = {
  id: 'u1',
  role: 'PATIENT',
  status: 'ACTIVE',
  email: 'riya@example.com',
  name: 'Riya Shah',
  unreadNotifications: 0,
  version: 3,
  createdAt: '2026-12-06T10:00:00.000Z',
  updatedAt: '2026-12-06T10:00:00.000Z',
};

function mockApi(...responses: Response[]) {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const r of responses) fetchImpl.mockResolvedValueOnce(r);
  return fetchImpl;
}

describe('AccountForm (GET /me, PATCH /me)', () => {
  it('loads the account with the bearer token and saves only via PATCH with expectedVersion', async () => {
    const fetchImpl = mockApi(
      jsonResponse(200, { data: { account } }),
      jsonResponse(200, { data: { ...account, phone: '+919812345678', version: 4 } }),
    );
    const { user } = renderWithProviders(<AccountForm />, {
      auth: fakeAuthClient(patient),
      fetchImpl,
    });

    expect(await screen.findByDisplayValue('Riya Shah')).toBeInTheDocument();
    expect(screen.getByText('riya@example.com')).toBeInTheDocument();
    const [getUrl, getInit] = fetchImpl.mock.calls[0] ?? [];
    expect(getUrl).toBe(`${API_URL}/me`);
    expect((getInit?.headers as Record<string, string>).Authorization).toBe(`Bearer ${ID_TOKEN}`);

    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled(); // nothing changed yet
    await user.type(screen.getByLabelText('Mobile number'), '+919812345678');
    await user.selectOptions(screen.getByLabelText('Gender'), 'FEMALE');
    await user.type(screen.getByLabelText('Date of birth'), '1990-05-01');
    await user.click(save);

    expect(await screen.findByText('Your details were saved.')).toBeInTheDocument();
    const [patchUrl, patchInit] = fetchImpl.mock.calls[1] ?? [];
    expect(patchUrl).toBe(`${API_URL}/me`);
    expect(patchInit?.method).toBe('PATCH');
    expect(JSON.parse(patchInit?.body as string)).toEqual({
      name: 'Riya Shah',
      phone: '+919812345678',
      dateOfBirth: '1990-05-01',
      gender: 'FEMALE',
      expectedVersion: 3,
    });
  });

  it('clears emptied optional fields by sending null', async () => {
    const stored = {
      ...account,
      phone: '+919812345678',
      dateOfBirth: '1990-05-01',
      gender: 'FEMALE' as const,
    };
    const fetchImpl = mockApi(
      jsonResponse(200, { data: { account: stored } }),
      jsonResponse(200, { data: { ...account, version: 4 } }),
    );
    const { user } = renderWithProviders(<AccountForm />, {
      auth: fakeAuthClient(patient),
      fetchImpl,
    });
    await user.clear(await screen.findByLabelText('Mobile number'));
    await user.clear(screen.getByLabelText('Date of birth'));
    await user.selectOptions(screen.getByLabelText('Gender'), '');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Your details were saved.')).toBeInTheDocument();
    expect(JSON.parse(fetchImpl.mock.calls[1]?.[1]?.body as string)).toEqual({
      name: 'Riya Shah',
      phone: null,
      dateOfBirth: null,
      gender: null,
      expectedVersion: 3,
    });
    expect(screen.getByLabelText('Mobile number')).toHaveValue('');
  });

  it('on 409 VERSION_CONFLICT keeps the edit, shows the saved value and lets the user discard', async () => {
    const fetchImpl = mockApi(
      jsonResponse(200, { data: { account } }),
      jsonResponse(409, {
        error: {
          code: 'VERSION_CONFLICT',
          message: 'changed',
          details: { current: { ...account, name: 'Riya Mehta', version: 5 } },
          requestId: 'r1',
        },
      }),
    );
    const { user } = renderWithProviders(<AccountForm />, {
      auth: fakeAuthClient(patient),
      fetchImpl,
    });
    await user.clear(await screen.findByLabelText('Full name'));
    await user.type(screen.getByLabelText('Full name'), 'Riya S');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText(/changed elsewhere/)).toBeInTheDocument();
    expect(screen.getByLabelText('Full name')).toHaveValue('Riya S');
    expect(screen.getByText('Full name: Riya Mehta')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Discard my edits' }));
    expect(screen.getByLabelText('Full name')).toHaveValue('Riya Mehta');
    expect(screen.queryByText(/changed elsewhere/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('a background reload keeps unsaved edits; saving reports the conflict, then merges', async () => {
    const elsewhere = { ...account, phone: '+919900000000', version: 5 };
    const fetchImpl = mockApi(
      jsonResponse(200, { data: { account } }),
      jsonResponse(200, { data: { account: elsewhere } }), // background reload
      jsonResponse(409, {
        error: {
          code: 'VERSION_CONFLICT',
          message: 'changed',
          details: { current: elsewhere },
          requestId: 'r1',
        },
      }),
      jsonResponse(200, { data: { ...elsewhere, name: 'Riya S', version: 6 } }),
    );
    const { user, queryClient } = renderWithProviders(<AccountForm />, {
      auth: fakeAuthClient(patient),
      fetchImpl,
    });
    const name = await screen.findByLabelText('Full name');
    await user.clear(name);
    await user.type(name, 'Riya S');

    await act(() => queryClient.refetchQueries({ queryKey: ME_QUERY_KEY }));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(name).toHaveValue('Riya S');

    const bodyOf = (call: number) =>
      JSON.parse(fetchImpl.mock.calls[call]?.[1]?.body as string) as Record<string, unknown>;
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/kept your unsaved edits/)).toBeInTheDocument();
    // The version the edits started from — not the reloaded one, which would hide the conflict.
    expect(bodyOf(2).expectedVersion).toBe(3);
    expect(name).toHaveValue('Riya S');
    expect(screen.getByLabelText('Mobile number')).toHaveValue('+919900000000');
    expect(screen.queryByText('Currently saved:')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Your details were saved.')).toBeInTheDocument();
    expect(bodyOf(3)).toEqual({ name: 'Riya S', phone: '+919900000000', expectedVersion: 5 });
  });

  it('a failed background reload keeps the form and its unsaved edits', async () => {
    const fetchImpl = mockApi(jsonResponse(200, { data: { account } }), jsonResponse(500, {}));
    const { user, queryClient } = renderWithProviders(<AccountForm />, {
      auth: fakeAuthClient(patient),
      fetchImpl,
    });
    await user.type(await screen.findByLabelText('Full name'), ' Mehta');
    await act(() => queryClient.refetchQueries({ queryKey: ME_QUERY_KEY }));
    expect(queryClient.getQueryState(ME_QUERY_KEY)?.status).toBe('error');
    expect(screen.getByLabelText('Full name')).toHaveValue('Riya Shah Mehta');
  });

  it('a background reload refreshes a form without unsaved edits', async () => {
    const fetchImpl = mockApi(
      jsonResponse(200, { data: { account } }),
      jsonResponse(200, { data: { account: { ...account, name: 'Riya Mehta', version: 4 } } }),
    );
    const { queryClient } = renderWithProviders(<AccountForm />, {
      auth: fakeAuthClient(patient),
      fetchImpl,
    });
    expect(await screen.findByDisplayValue('Riya Shah')).toBeInTheDocument();
    await act(() => queryClient.refetchQueries({ queryKey: ME_QUERY_KEY }));
    expect(await screen.findByDisplayValue('Riya Mehta')).toBeInTheDocument();
  });

  it('shows server errors and blocks invalid input locally', async () => {
    const fetchImpl = mockApi(
      jsonResponse(200, { data: { account } }),
      jsonResponse(403, {
        error: { code: 'ACCOUNT_DISABLED', message: 'This account is disabled', requestId: 'r' },
      }),
    );
    const { user } = renderWithProviders(<AccountForm />, {
      auth: fakeAuthClient(patient),
      fetchImpl,
    });
    await user.type(await screen.findByLabelText('Mobile number'), '123');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/Invalid E.164|Invalid/)).toBeInTheDocument();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await user.clear(screen.getByLabelText('Mobile number'));
    await user.type(screen.getByLabelText('Mobile number'), '+919812345678');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This account is disabled');
  });

  it('rejects an impossible date of birth before calling the API', async () => {
    const fetchImpl = mockApi(jsonResponse(200, { data: { account } }));
    const { user } = renderWithProviders(<AccountForm />, {
      auth: fakeAuthClient(patient),
      fetchImpl,
    });
    const dateOfBirth = await screen.findByLabelText('Date of birth');
    await user.type(dateOfBirth, '2099-01-01');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Date of birth cannot be in the future')).toBeInTheDocument();

    await user.clear(dateOfBirth);
    await user.type(dateOfBirth, '1899-12-31');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Enter a date from 1900 onwards')).toBeInTheDocument();
    expect(fetchImpl).toHaveBeenCalledTimes(1); // only the initial GET
  });

  it('shows a generic message for non-API failures and a load error', async () => {
    const fetchImpl = mockApi(jsonResponse(500, {}));
    renderWithProviders(<AccountForm />, { auth: fakeAuthClient(patient), fetchImpl });
    expect(await screen.findByRole('alert')).toHaveTextContent('could not load your account');
  });
});
