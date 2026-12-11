import {
  REPORT_SIGNATURE_BYTES,
  httpStatusFor,
  matchesReportSignature,
  todayInIndia,
  uploadReportRequestSchema,
  type Report,
  type Role,
  type WeeklySchedule,
} from '@careloop/shared';
import {
  analyticsSummary,
  analyticsTimeseries,
  createDoctor,
  getMe,
  listAudit,
  listUsers,
  patchMe,
  patchUser,
  setUserStatus,
  unreadCount,
  userDetail,
  userReports,
} from './admin';
import {
  LEAD_MS,
  actOnAppointment,
  bookAppointment,
  cancellationQuote,
  changePrescription,
  createOrder,
  createPrescription,
  failPayment,
  getAppointment,
  listAppointments,
  listPayments,
  manualRefund,
  runSchedulers,
  shareReport,
  unshareReport,
  verifyPayment,
} from './appointments';
import {
  DemoError,
  audit,
  checkVersion,
  found,
  newId,
  newestFirst,
  notFound,
  ok,
  page,
  text,
  type Body,
  type Context,
  type Handler,
  type Result,
} from './context';
import { loadDb, saveDb, type DemoDb, type StoredReport } from './db';
import { deleteDemoFile, getDemoFile, putDemoFile, samplePdf } from './files';
import { DOCTOR_REPORT_STATUSES } from './rules';
import { addDays, istDateOf, slotsFromSchedule } from './slots';

/**
 * In-browser stand-in for the CareLoop API (docs/API_SPEC.md), used only in demo mode. The
 * screens call it through the normal ApiClient, so switching to AWS changes no screen code.
 * Nothing here is a security boundary: all data belongs to the visitor's own browser.
 */

// --- Doctors --------------------------------------------------------------------------------

const listDoctors: Handler = ({ db, query }) => {
  const q = query.get('q')?.trim().toLowerCase();
  const specialty = query.get('specialty');
  const city = query.get('city');
  const min = Number(query.get('minFeePaise') ?? 0);
  const max = Number(query.get('maxFeePaise') ?? Infinity);
  const rows = db.doctors.filter((d) => {
    const name = d.name.toLowerCase();
    return (
      d.status === 'ACTIVE' &&
      (!q || name.startsWith(q) || name.replace(/^dr\. /, '').startsWith(q)) &&
      (!specialty || d.specialty === specialty) &&
      (!city || d.city === city) &&
      d.feePaise >= min &&
      d.feePaise <= max
    );
  });
  return page(
    rows.map((d) => ({
      id: d.id,
      name: d.name,
      specialty: d.specialty,
      city: d.city,
      experienceYears: d.experienceYears,
      feePaise: d.feePaise,
      qualifications: d.qualifications,
    })),
    query,
  );
};

const getDoctor: Handler = (c) =>
  ok(found(c.db.doctors.find((d) => d.id === c.params[0] && d.status === 'ACTIVE')));

const ownProfile = (c: Context) => found(c.db.doctors.find((d) => d.id === c.me.id));

const listSlots: Handler = ({ db, me, now, query, params }) => {
  const doctorId = found(params[0]);
  const from = query.get('from') ?? todayInIndia(now);
  const to = query.get('to') ?? from;
  if (to > addDays(from, 30)) throw new DemoError('VALIDATION_ERROR', 'The range is over 30 days');
  const earliest = now.getTime() + LEAD_MS;
  return ok(
    (db.slots[doctorId] ?? []).filter((s) => {
      const date = istDateOf(s.startAt);
      if (date < from || date > to) return false;
      return me.id === doctorId || (s.status === 'AVAILABLE' && Date.parse(s.startAt) >= earliest);
    }),
  );
};

const PROFILE_FIELDS = [
  'specialty',
  'city',
  'qualifications',
  'experienceYears',
  'feePaise',
  'bio',
  'slotMinutes',
];

const patchProfile: Handler = (c) => {
  const profile = ownProfile(c);
  checkVersion(profile, c.body);
  const changes = Object.entries(c.body).filter(([key]) => PROFILE_FIELDS.includes(key));
  Object.assign(profile, Object.fromEntries(changes), { version: profile.version + 1 });
  audit(c, c.me, 'DOCTOR_PROFILE_UPDATED', 'DOCTOR', profile.id, {
    fields: changes.map(([key]) => key),
  });
  return ok(profile);
};

const getSchedule: Handler = (c) => ok(c.db.schedules[c.me.id] ?? { days: [] });

const putSchedule: Handler = (c) => {
  const days = c.body.days as WeeklySchedule['days'];
  const current = c.db.schedules[c.me.id];
  if (current?.version !== undefined)
    checkVersion({ ...current, version: current.version }, c.body);
  for (const { windows } of days) {
    const sorted = [...windows].sort((a, b) => a.start.localeCompare(b.start));
    sorted.forEach((w, i) => {
      if (w.start >= w.end) {
        throw new DemoError('VALIDATION_ERROR', 'Working hours must end after they start.');
      }
      const before = sorted[i - 1];
      if (before && before.end > w.start) {
        throw new DemoError('BUSINESS_RULE_VIOLATION', 'Working hours on the same day overlap.');
      }
    });
  }
  const schedule = { days, version: (current?.version ?? 0) + 1 };
  c.db.schedules[c.me.id] = schedule;
  audit(c, c.me, 'SCHEDULE_UPDATED', 'DOCTOR', c.me.id);
  return ok(schedule);
};

const generateSlots: Handler = (c) => {
  const from = text(c.body, 'from', 10, 10);
  const to = text(c.body, 'to', 10, 10);
  if (from < todayInIndia(c.now) || to < from || to > addDays(from, 30)) {
    throw new DemoError('VALIDATION_ERROR', 'Choose up to 30 days, starting today or later.');
  }
  const schedule = c.db.schedules[c.me.id] ?? { days: [] };
  const existing = c.db.slots[c.me.id] ?? [];
  const now = c.now.toISOString();
  const wanted = slotsFromSchedule(schedule, ownProfile(c).slotMinutes, from, to).filter(
    (s) => s.startAt > now,
  );
  // Overlap check, not just equal starts: the slot length may have changed since.
  const created = wanted.filter(
    (s) => !existing.some((e) => e.startAt < s.endAt && s.startAt < e.endAt),
  );
  c.db.slots[c.me.id] = [...existing, ...created].sort((a, b) =>
    a.startAt.localeCompare(b.startAt),
  );
  return ok({ created: created.length, skippedExisting: wanted.length - created.length }, 201);
};

const setSlotBlocked =
  (block: boolean): Handler =>
  (c) => {
    const slot = found(c.db.slots[c.me.id]?.find((s) => s.startAt === c.params[0]));
    if (slot.status !== (block ? 'AVAILABLE' : 'BLOCKED')) {
      throw new DemoError('SLOT_UNAVAILABLE', 'This slot is booked or was just changed.');
    }
    slot.status = block ? 'BLOCKED' : 'AVAILABLE';
    return ok(slot);
  };

// --- Reports --------------------------------------------------------------------------------

function reportDto(db: DemoDb, stored: StoredReport): Report {
  const { patientId, ...report } = stored;
  void patientId; // Not part of the response (API_SPEC §4.5).
  return {
    ...report,
    sharedAppointmentIds: db.shares
      .filter((s) => s.reportId === report.id)
      .map((s) => s.appointmentId),
  };
}

const ownReports = (c: Context) =>
  c.db.reports.filter((r) => r.patientId === c.me.id && r.status !== 'DELETED');
const ownReport = (c: Context) => found(ownReports(c).find((r) => r.id === c.params[0]));

const createReport: Handler = (c) => {
  const parsed = uploadReportRequestSchema.safeParse(c.body);
  if (!parsed.success) {
    throw new DemoError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid report');
  }
  const at = c.now.toISOString();
  const report: StoredReport = {
    ...parsed.data,
    id: newId(),
    patientId: c.me.id,
    status: 'PENDING_UPLOAD',
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  c.db.reports.push(report);
  const upload = {
    method: 'PUT',
    url: `demo-upload:${report.id}`,
    headers: { 'Content-Type': report.contentType },
  };
  return ok({ report: reportDto(c.db, report), upload, expiresInSeconds: 300 }, 201);
};

const downloadUrl: Handler = async (c) => {
  const report = found(c.db.reports.find((r) => r.id === c.params[0] && r.status === 'AVAILABLE'));
  const isShared =
    c.me.role === 'DOCTOR' &&
    c.db.appointments.some(
      (a) =>
        a.doctorId === c.me.id &&
        DOCTOR_REPORT_STATUSES.includes(a.status) &&
        c.db.shares.some((s) => s.appointmentId === a.id && s.reportId === report.id),
    );
  if (report.patientId !== c.me.id && !isShared) throw notFound();
  if (isShared) audit(c, c.me, 'REPORT_DOWNLOADED', 'REPORT', report.id);
  const file = (await getDemoFile(report.id)) ?? samplePdf(report.title);
  return ok({ url: URL.createObjectURL(file), expiresInSeconds: 300 });
};

const deleteReport: Handler = async (c) => {
  const report = ownReport(c);
  report.status = 'DELETED';
  c.db.shares = c.db.shares.filter((s) => s.reportId !== report.id);
  audit(c, c.me, 'REPORT_DELETED', 'REPORT', report.id);
  await deleteDemoFile(report.id);
  return ok(null);
};

// --- Notifications --------------------------------------------------------------------------

const listNotifications: Handler = ({ db, me, query }) => {
  const unreadOnly = query.get('unreadOnly') === 'true';
  const rows = db.notifications.filter((n) => n.userId === me.id && !(unreadOnly && n.read));
  const result = page(newestFirst(rows), query);
  return { ...result, meta: { ...result.meta, unreadCount: unreadCount(db, me.id) } };
};

const markRead: Handler = ({ db, me, params }) => {
  for (const n of db.notifications) {
    if (n.userId === me.id && (params[0] === undefined || n.id === params[0])) n.read = true;
  }
  return ok(null);
};

// --- Routes ---------------------------------------------------------------------------------

const ANY: Role[] = ['ADMIN', 'DOCTOR', 'PATIENT'];
const P: Role[] = ['PATIENT'];
const D: Role[] = ['DOCTOR'];
const A: Role[] = ['ADMIN'];

/** `:x` matches one path segment. The first match wins, so fixed paths come before `:x`. */
const ROUTES: [method: string, path: string, roles: Role[], handler: Handler][] = [
  ['GET', '/me', ANY, getMe],
  ['PATCH', '/me', ANY, patchMe],

  ['PATCH', '/doctors/me/profile', D, patchProfile],
  ['GET', '/doctors/me/schedule', D, getSchedule],
  ['PUT', '/doctors/me/schedule', D, putSchedule],
  ['POST', '/doctors/me/slots/generate', D, generateSlots],
  ['POST', '/doctors/me/slots/:startAt/block', D, setSlotBlocked(true)],
  ['POST', '/doctors/me/slots/:startAt/unblock', D, setSlotBlocked(false)],
  ['GET', '/doctors', ANY, listDoctors],
  ['GET', '/doctors/:id', ANY, getDoctor],
  ['GET', '/doctors/:id/slots', ANY, listSlots],

  ['GET', '/appointments', ANY, listAppointments],
  ['POST', '/appointments', P, bookAppointment],
  ['GET', '/appointments/:id', ANY, getAppointment],
  ['GET', '/appointments/:id/cancellation-quote', ANY, cancellationQuote],
  ['POST', '/appointments/:id/payments', P, createOrder],
  ['POST', '/appointments/:id/reports', P, shareReport],
  ['DELETE', '/appointments/:id/reports/:reportId', P, unshareReport],
  ['POST', '/appointments/:id/prescriptions', D, createPrescription],
  ['PATCH', '/appointments/:id/prescriptions/:rxId', D, changePrescription(false)],
  ['POST', '/appointments/:id/prescriptions/:rxId/revoke', D, changePrescription(true)],
  ['POST', '/appointments/:id/:action', ANY, actOnAppointment],

  ['POST', '/payments/verify', P, verifyPayment],
  ['POST', '/payments/failure', P, failPayment],
  ['GET', '/payments', ['PATIENT', 'ADMIN'], listPayments],
  ['POST', '/payments/:id/refund', A, manualRefund],

  ['POST', '/reports/upload-url', P, createReport],
  [
    'GET',
    '/reports',
    P,
    (c) =>
      page(
        newestFirst(ownReports(c)).map((r) => reportDto(c.db, r)),
        c.query,
      ),
  ],
  ['GET', '/reports/:id', P, (c) => ok(reportDto(c.db, ownReport(c)))],
  ['GET', '/reports/:id/download-url', ['PATIENT', 'DOCTOR'], downloadUrl],
  ['DELETE', '/reports/:id', P, deleteReport],

  [
    'GET',
    '/prescriptions',
    ['PATIENT', 'DOCTOR'],
    (c) => {
      const own = c.db.prescriptions.filter((p) => [p.patientId, p.doctorId].includes(c.me.id));
      return page(newestFirst(own), c.query);
    },
  ],

  ['GET', '/notifications', ANY, listNotifications],
  ['POST', '/notifications/read-all', ANY, markRead],
  ['POST', '/notifications/:id/read', ANY, markRead],

  ['GET', '/admin/users', A, listUsers],
  ['GET', '/admin/users/:id', A, userDetail],
  ['PATCH', '/admin/users/:id', A, patchUser],
  ['GET', '/admin/users/:id/reports', A, userReports],
  ['POST', '/admin/users/:id/disable', A, setUserStatus('DISABLED')],
  ['POST', '/admin/users/:id/enable', A, setUserStatus('ACTIVE')],
  ['POST', '/admin/doctors', A, createDoctor],
  ['GET', '/admin/analytics/summary', A, analyticsSummary],
  ['GET', '/admin/analytics/timeseries', A, analyticsTimeseries],
  ['GET', '/admin/audit-logs', A, listAudit],
];

function matchPath(pattern: string, path: string): string[] | null {
  const want = pattern.split('/');
  const got = path.split('/');
  if (want.length !== got.length) return null;
  const params: string[] = [];
  for (const [i, part] of want.entries()) {
    const value = got[i] ?? '';
    if (part.startsWith(':')) params.push(decodeURIComponent(value));
    else if (part !== value) return null;
  }
  return params;
}

export const DEMO_API_URL = 'https://demo.careloop.invalid';
export const demoToken = (userId: string) => `demo.${userId}`;

async function handle(url: URL, init: RequestInit): Promise<Result> {
  const db = loadDb();
  const now = new Date();
  runSchedulers({ db, now });
  const userId = new Headers(init.headers).get('Authorization')?.replace('Bearer demo.', '');
  const me = db.accounts.find((a) => a.id === userId);
  if (!me) throw new DemoError('UNAUTHENTICATED', 'Please sign in again.');
  if (me.status !== 'ACTIVE') throw new DemoError('ACCOUNT_DISABLED', 'This account is disabled.');

  for (const [method, pattern, roles, handler] of ROUTES) {
    const params = method === init.method ? matchPath(pattern, url.pathname) : null;
    if (!params) continue;
    if (!roles.includes(me.role)) throw new DemoError('FORBIDDEN', 'Not allowed for your role.');
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Body) : {};
    const result = await handler({ db, me, now, query: url.searchParams, body, params });
    // Only a request that succeeded is saved, like the API's all-or-nothing transactions.
    saveDb(db);
    return result;
  }
  throw notFound();
}

/** One request at a time: each reads the whole database and writes it back. */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work);
  queue = run.catch(() => undefined);
  return run;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Drop-in `fetch` for ApiClient. */
export const demoFetch: typeof fetch = async (input, init = {}) => {
  // A short pause, so loading states look as they do against a real API.
  await new Promise((resolve) => setTimeout(resolve, 150));
  const url = input instanceof Request ? input.url : String(input);
  try {
    const { status = 200, data, meta } = await enqueue(() => handle(new URL(url), init));
    return json(status, meta ? { data, meta } : { data });
  } catch (error) {
    if (!(error instanceof DemoError)) throw error;
    const { code, message, details } = error;
    return json(httpStatusFor(code), {
      error: { code, message, ...(details ? { details } : {}), requestId: newId() },
    });
  }
};

/** Stands in for the presigned S3 PUT plus the server-side finalizer. */
export const demoUpload = (url: string, file: Blob): Promise<void> =>
  enqueue(async () => {
    const id = url.replace('demo-upload:', '');
    const head = new Uint8Array(await file.slice(0, REPORT_SIGNATURE_BYTES).arrayBuffer());
    const db = loadDb();
    const report = db.reports.find((r) => r.id === id);
    if (!report) return;
    if (matchesReportSignature(report.contentType, head)) {
      await putDemoFile(id, file);
      report.status = 'AVAILABLE';
    } else {
      report.status = 'REJECTED';
      report.rejectReason = 'CONTENT_MISMATCH';
    }
    report.version += 1;
    report.updatedAt = new Date().toISOString();
    saveDb(db);
  });
