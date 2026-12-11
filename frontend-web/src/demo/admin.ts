import {
  todayInIndia,
  updateMeRequestSchema,
  type Account,
  type AnalyticsDay,
  type DoctorProfile,
} from '@careloop/shared';
import {
  DemoError,
  audit,
  found,
  newId,
  ok,
  page,
  text,
  type Context,
  type Handler,
} from './context';
import type { DemoDb } from './db';
import { addDays, istDateOf } from './slots';

export const unreadCount = (db: DemoDb, userId: string) =>
  db.notifications.filter((n) => n.userId === userId && !n.read).length;

const accountDto = (db: DemoDb, a: Account): Account => ({
  ...a,
  unreadNotifications: unreadCount(db, a.id),
});

function patchAccount(c: Context, account: Account): Account {
  const parsed = updateMeRequestSchema.safeParse(c.body);
  if (!parsed.success) {
    throw new DemoError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid details');
  }
  const { expectedVersion, ...fields } = parsed.data;
  if (account.version !== expectedVersion) {
    throw new DemoError('VERSION_CONFLICT', 'These details were changed elsewhere.', {
      current: accountDto(c.db, account),
    });
  }
  for (const [key, value] of Object.entries(fields)) {
    if (value === null) delete account[key as 'phone' | 'dateOfBirth' | 'gender'];
    else if (value !== undefined) Object.assign(account, { [key]: value });
  }
  account.version += 1;
  account.updatedAt = c.now.toISOString();
  const profile = c.db.doctors.find((d) => d.id === account.id);
  if (profile) profile.name = account.name;
  audit(c, c.me, 'ACCOUNT_UPDATED', 'USER', account.id, { fields: Object.keys(fields) });
  return accountDto(c.db, account);
}

export const getMe: Handler = (c) => {
  const doctorProfile = c.db.doctors.find((d) => d.id === c.me.id);
  return ok({ account: accountDto(c.db, c.me), ...(doctorProfile ? { doctorProfile } : {}) });
};
export const patchMe: Handler = (c) => ok(patchAccount(c, c.me));

const userById = (c: Context) => found(c.db.accounts.find((a) => a.id === c.params[0]));
export const patchUser: Handler = (c) => ok(patchAccount(c, userById(c)));

const withoutTitle = (name: string) => name.toLowerCase().replace(/^dr\.? /, '');

export const listUsers: Handler = ({ db, query }) => {
  const q = withoutTitle(query.get('q')?.trim() ?? '');
  const status = query.get('status');
  return page(
    db.accounts
      .filter(
        (a) =>
          a.role === query.get('role') &&
          (!status || a.status === status) &&
          withoutTitle(a.name).startsWith(q),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => accountDto(db, a)),
    query,
  );
};

export const userDetail: Handler = (c) => {
  const account = userById(c);
  const doctorProfile = c.db.doctors.find((d) => d.id === account.id);
  return ok({
    account: accountDto(c.db, account),
    ...(doctorProfile ? { doctorProfile } : {}),
    counts: {
      appointments: c.db.appointments.filter((a) => [a.patientId, a.doctorId].includes(account.id))
        .length,
      reports: c.db.reports.filter((r) => r.patientId === account.id && r.status !== 'DELETED')
        .length,
    },
  });
};

/** Metadata only (D8): no title, no file name, no URL. */
export const userReports: Handler = (c) =>
  ok(
    c.db.reports
      .filter((r) => r.patientId === c.params[0])
      .map((r) => ({
        id: r.id,
        status: r.status,
        sizeBytes: r.sizeBytes,
        contentType: r.contentType,
        shareCount: c.db.shares.filter((s) => s.reportId === r.id).length,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
  );

export const setUserStatus =
  (status: Account['status']): Handler =>
  (c) => {
    const account = userById(c);
    if (account.id === c.me.id) {
      throw new DemoError('BUSINESS_RULE_VIOLATION', 'You cannot disable your own account.');
    }
    account.status = status;
    account.version += 1;
    account.updatedAt = c.now.toISOString();
    const profile = c.db.doctors.find((d) => d.id === account.id);
    if (profile) profile.status = status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';
    audit(c, c.me, status === 'ACTIVE' ? 'USER_ENABLED' : 'USER_DISABLED', 'USER', account.id);
    return ok(accountDto(c.db, account));
  };

export const createDoctor: Handler = (c) => {
  const email = text(c.body, 'email', 3, 254).toLowerCase();
  if (c.db.accounts.some((a) => a.email === email)) {
    throw new DemoError('EMAIL_EXISTS', 'An account with this email already exists.');
  }
  const at = c.now.toISOString();
  const account: Account = {
    id: newId(),
    role: 'DOCTOR',
    status: 'ACTIVE',
    email,
    name: text(c.body, 'name', 2, 80),
    ...(typeof c.body.phone === 'string' ? { phone: c.body.phone } : {}),
    unreadNotifications: 0,
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  const doctorProfile: DoctorProfile = {
    id: account.id,
    name: account.name,
    specialty: text(c.body, 'specialty', 2, 80),
    city: text(c.body, 'city', 2, 80),
    qualifications: c.body.qualifications as string[],
    experienceYears: Number(c.body.experienceYears),
    feePaise: Number(c.body.feePaise),
    currency: 'INR',
    slotMinutes: c.body.slotMinutes as DoctorProfile['slotMinutes'],
    status: 'ACTIVE',
    version: 1,
  };
  c.db.accounts.push(account);
  c.db.doctors.push(doctorProfile);
  audit(c, c.me, 'DOCTOR_CREATED', 'USER', account.id);
  return ok({ account, doctorProfile }, 201);
};

// --- Analytics and audit log ----------------------------------------------------------------

function rangeOf({ query, now }: Context) {
  const to = query.get('to') ?? todayInIndia(now);
  const from = query.get('from') ?? addDays(to, -29);
  return { from, to };
}

const sum = <T>(items: T[], value: (item: T) => number) =>
  items.reduce((total, item) => total + value(item), 0);

function countBy(keys: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of keys) counts[key] = (counts[key] ?? 0) + 1;
  return counts;
}

/** Everything that happened on the days `has` accepts. */
function activity(db: DemoDb, has: (iso: string) => boolean) {
  const appointments = db.appointments.filter((a) => has(a.startAt));
  const paid = db.payments.filter((p) => p.razorpayPaymentId && has(p.createdAt));
  return {
    appointments,
    revenuePaise: sum(paid, (p) => p.amountPaise),
    refundsPaise: sum(
      db.refunds.filter((r) => has(r.createdAt)),
      (r) => r.amountPaise,
    ),
    newPatients: db.accounts.filter((a) => a.role === 'PATIENT' && has(a.createdAt)).length,
  };
}

export const analyticsSummary: Handler = (c) => {
  const { from, to } = rangeOf(c);
  const { appointments, ...totals } = activity(c.db, (iso) => {
    const date = istDateOf(iso);
    return date >= from && date <= to;
  });
  return ok({
    appointments: {
      total: appointments.length,
      byStatus: countBy(appointments.map((a) => a.status)),
    },
    ...totals,
    activeDoctors: c.db.doctors.filter((d) => d.status === 'ACTIVE').length,
    topSpecialties: Object.entries(countBy(appointments.map((a) => a.specialty)))
      .map(([specialty, count]) => ({ specialty, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
  });
};

export const analyticsTimeseries: Handler = (c) => {
  const { from, to } = rangeOf(c);
  const days: AnalyticsDay[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const { appointments, ...totals } = activity(c.db, (iso) => istDateOf(iso) === date);
    const statuses = countBy(appointments.map((a) => a.status));
    days.push({
      date,
      bookings: appointments.length,
      completed: statuses.COMPLETED ?? 0,
      cancelled: statuses.CANCELLED ?? 0,
      ...totals,
    });
  }
  return ok(days);
};

export const listAudit: Handler = ({ db, query }) => {
  const date = query.get('date');
  const actor = query.get('actorId');
  const type = query.get('entityType');
  return page(
    db.audit
      .filter(
        (l) =>
          (!date || istDateOf(l.at) === date) &&
          (!actor || l.actorId === actor) &&
          (!type || l.entityType === type),
      )
      .sort((a, b) => b.at.localeCompare(a.at)),
    query,
  );
};
