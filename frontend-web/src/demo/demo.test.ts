import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClient,
  accountSchema,
  type Account,
  type Appointment,
  type CancellationQuote,
  type Payment,
  type PaymentOrder,
  type Report,
  type ReportUpload,
  type Slot,
} from '@careloop/shared';
import { DEMO_CODE, DEMO_IDS, DEMO_LOGINS, DEMO_PASSWORD } from './accounts';
import { loadDb, saveDb } from './db';
import { demoAuthClient } from './demo-auth-client';
import { createSeed } from './seed';
import { DEMO_API_URL, demoFetch, demoToken, demoUpload } from './server';
import { slotsFromSchedule } from './slots';

const NOW = new Date('2026-12-11T06:00:00Z'); // Friday, 11:30 in India
const OTHER_PATIENT = '10000000-0000-4000-8000-000000000002';
const OTHER_DOCTOR = '20000000-0000-4000-8000-000000000002';

const as = (userId: string) =>
  new ApiClient({
    baseUrl: DEMO_API_URL,
    getIdToken: () => Promise.resolve(demoToken(userId)),
    fetchImpl: demoFetch,
  });
const patient = as(DEMO_IDS.patient);
const doctor = as(DEMO_IDS.doctor);
const admin = as(DEMO_IDS.admin);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});
afterEach(() => vi.useRealTimers());

async function book(api = patient, doctorId: string = DEMO_IDS.doctor) {
  const slots = await api.getData<Slot[]>(`/doctors/${doctorId}/slots`, {
    query: { from: '2026-12-15', to: '2026-12-20' },
  });
  return api.send<Appointment>('POST', '/appointments', {
    body: { doctorId, slotStartAt: slots[0]?.startAt, reason: 'Check-up' },
  });
}
async function pay(a: Appointment) {
  const order = await patient.send<PaymentOrder>('POST', `/appointments/${a.id}/payments`);
  const body = { razorpayOrderId: order.razorpayOrderId, razorpayPaymentId: 'pay_1' };
  const result = await patient.send<{ appointment: Appointment }>('POST', '/payments/verify', {
    body,
  });
  return result.appointment;
}
const act = (api: ApiClient, a: Appointment, action: string, extra: object = {}) =>
  api.send<Appointment>('POST', `/appointments/${a.id}/${action}`, {
    body: { expectedVersion: a.version, ...extra },
  });
const code = (value: string) => expect.objectContaining({ code: value });

describe('sample data', () => {
  it('can be created on every day of the week, with valid accounts', () => {
    for (let day = 0; day < 7; day += 1) {
      const db = createSeed(new Date(NOW.getTime() + day * 86_400_000));
      expect(db.appointments.length).toBeGreaterThan(40);
      for (const account of db.accounts)
        expect(accountSchema.safeParse(account).success).toBe(true);
    }
  });

  it('turns weekly hours in India time into UTC slots', () => {
    const schedule = {
      days: [{ weekday: 'FRI' as const, windows: [{ start: '09:00', end: '10:10' }] }],
    };
    expect(
      slotsFromSchedule(schedule, 30, '2026-12-11', '2026-12-17').map((s) => s.startAt),
    ).toEqual(['2026-12-11T03:30:00.000Z', '2026-12-11T04:00:00.000Z']);
  });
});

describe('demo sign-in', () => {
  it('accepts the fixed password for every role and rejects others', async () => {
    for (const { email, role } of DEMO_LOGINS) {
      await expect(demoAuthClient.signInWithPassword(email, 'wrong')).rejects.toThrow();
      expect(await demoAuthClient.signInWithPassword(email, DEMO_PASSWORD)).toBe('DONE');
      expect((await demoAuthClient.getSession())?.role).toBe(role);
    }
    await demoAuthClient.signOut();
    expect(await demoAuthClient.getSession()).toBeNull();
    expect(await demoAuthClient.getIdToken()).toBeNull();
  });

  it('signs up a patient, never storing the typed password', async () => {
    const email = 'new@example.com';
    await demoAuthClient.signUp({ email, password: 'Own-Secret-9', name: 'New Person' });
    await expect(demoAuthClient.confirmSignUp(email, '000000')).rejects.toThrow();
    await demoAuthClient.confirmSignUp(email, DEMO_CODE);
    expect(JSON.stringify(loadDb())).not.toContain('Own-Secret-9');
    await expect(demoAuthClient.signInWithPassword(email, DEMO_PASSWORD)).rejects.toThrow();
    expect(await demoAuthClient.signInWithPassword(email, 'Own-Secret-9')).toBe('DONE');
  });

  it('supports email codes and password reset', async () => {
    const email = DEMO_LOGINS[0]!.email;
    expect(await demoAuthClient.signInWithEmailCode(email)).toBe('CONFIRM_EMAIL_CODE');
    expect(await demoAuthClient.confirmSignIn(DEMO_CODE)).toBe('DONE');
    await demoAuthClient.confirmPasswordReset(email, DEMO_CODE, 'Changed-9');
    expect(await demoAuthClient.signInWithPassword(email, 'Changed-9')).toBe('DONE');
  });
});

describe('appointments', () => {
  it('books, pays, confirms and cancels with a full refund, freeing the slot', async () => {
    const held = await book();
    expect(held).toMatchObject({
      status: 'PENDING_PAYMENT',
      allowedActions: expect.arrayContaining(['pay']) as unknown,
    });
    await expect(book(as(OTHER_PATIENT)).then((a) => a.startAt)).resolves.not.toBe(held.startAt);
    await expect(book()).rejects.toEqual(code('BUSINESS_RULE_VIOLATION'));

    const requested = await pay(held);
    expect(requested.status).toBe('REQUESTED');
    const confirmed = await act(doctor, requested, 'accept');
    expect(confirmed.status).toBe('CONFIRMED');
    await expect(act(patient, requested, 'cancel', { reason: 'Busy' })).rejects.toEqual(
      code('VERSION_CONFLICT'),
    );

    const quote = await patient.getData<CancellationQuote>(
      `/appointments/${held.id}/cancellation-quote`,
    );
    expect(quote).toMatchObject({ rule: 'PATIENT_24H_PLUS', refundPaise: 90_000 });
    const cancelled = await act(patient, confirmed, 'cancel', { reason: 'Busy' });
    expect(cancelled.cancellation).toMatchObject({ refundPercent: 100, refundPaise: 90_000 });
    const slot = loadDb().slots[DEMO_IDS.doctor]?.find((s) => s.startAt === held.startAt);
    expect(slot?.status).toBe('AVAILABLE');
  });

  it('expires an unpaid hold after 10 minutes', async () => {
    const held = await book();
    vi.setSystemTime(NOW.getTime() + 10 * 60_000);
    const later = await patient.getData<Appointment>(`/appointments/${held.id}`);
    expect(later).toMatchObject({ status: 'EXPIRED', allowedActions: [] });
  });

  it('hides appointments from people they do not belong to', async () => {
    const held = await book();
    for (const other of [as(OTHER_PATIENT), as(OTHER_DOCTOR)]) {
      await expect(other.getData(`/appointments/${held.id}`)).rejects.toEqual(code('NOT_FOUND'));
    }
    await expect(doctor.send('POST', '/appointments', { body: {} })).rejects.toEqual(
      code('FORBIDDEN'),
    );
    const seen = await admin.getData<Appointment>(`/appointments/${held.id}`);
    expect(seen).not.toHaveProperty('reason');
    expect(seen).not.toHaveProperty('sharedReports');
  });

  it('never refunds more than was paid', async () => {
    const payments = await admin.request<{ data: Payment[] }>('GET', '/payments');
    const paid = payments.data.find((p) => p.status === 'CAPTURED')!;
    const refund = (amountPaise: number) =>
      admin.send('POST', `/payments/${paid.id}/refund`, {
        body: { amountPaise, reason: 'Goodwill' },
      });
    await refund(paid.amountPaise - 100);
    await expect(refund(101)).rejects.toEqual(code('BUSINESS_RULE_VIOLATION'));
  });
});

describe('reports', () => {
  const upload = async (content: string) => {
    const { report, upload: target } = await patient.send<ReportUpload>(
      'POST',
      '/reports/upload-url',
      {
        body: {
          fileName: 'a.pdf',
          contentType: 'application/pdf',
          sizeBytes: content.length,
          title: 'Scan',
        },
      },
    );
    await demoUpload(target.url, new Blob([content]));
    return patient.getData<Report>(`/reports/${report.id}`);
  };

  it('rejects a file that only pretends to be a PDF', async () => {
    expect(await upload('<html>')).toMatchObject({
      status: 'REJECTED',
      rejectReason: 'CONTENT_MISMATCH',
    });
  });

  it('opens a report to the doctor only while it is shared, and never to an admin', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:test' }));
    const report = await upload('%PDF-1.7');
    const path = `/reports/${report.id}/download-url`;
    const appointment = await pay(await book());
    await expect(doctor.getData(path)).rejects.toEqual(code('NOT_FOUND'));
    await patient.send('POST', `/appointments/${appointment.id}/reports`, {
      body: { reportId: report.id },
    });
    expect(await doctor.getData(path)).toMatchObject({ url: 'blob:test' });
    await expect(as(OTHER_DOCTOR).getData(path)).rejects.toEqual(code('NOT_FOUND'));
    await expect(admin.getData(path)).rejects.toEqual(code('FORBIDDEN'));
    await patient.send('DELETE', `/appointments/${appointment.id}/reports/${report.id}`);
    await expect(doctor.getData(path)).rejects.toEqual(code('NOT_FOUND'));
    vi.unstubAllGlobals();
  });
});

describe('admin', () => {
  it('is closed to other roles, and a disabled user is locked out', async () => {
    await expect(patient.getData('/admin/analytics/summary')).rejects.toEqual(code('FORBIDDEN'));
    const disabled = await admin.send<Account>('POST', `/admin/users/${DEMO_IDS.patient}/disable`);
    expect(disabled.status).toBe('DISABLED');
    await expect(patient.getData('/me')).rejects.toEqual(code('ACCOUNT_DISABLED'));
    await expect(
      demoAuthClient.signInWithPassword(DEMO_LOGINS[0]!.email, DEMO_PASSWORD),
    ).rejects.toThrow();
  });
});

it('replaces sample data older than a week', () => {
  saveDb({ ...loadDb(), accounts: [] });
  expect(loadDb().accounts).toHaveLength(0);
  vi.setSystemTime(NOW.getTime() + 8 * 86_400_000);
  expect(loadDb().accounts.length).toBeGreaterThan(0);
});
