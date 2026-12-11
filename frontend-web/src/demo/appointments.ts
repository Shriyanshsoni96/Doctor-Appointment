import {
  todayInIndia,
  type Appointment,
  type AppointmentAction,
  type AppointmentStatus,
  type Account,
  type Payment,
  type Prescription,
  type Refund,
  type Role,
} from '@careloop/shared';
// The real refund policy (D9, B3): a pure function, so the demo does not need its own copy.
import {
  quoteCancellationRefund,
  type CancellableStatus,
} from '../../../backend/src/domain/refund-policy';
import {
  DemoError,
  audit,
  checkVersion,
  found,
  newId,
  newestFirst,
  notFound,
  notify,
  ok,
  page,
  text,
  type Body,
  type Context,
  type Handler,
  type Scope,
} from './context';
import type { DemoDb, StoredAppointment } from './db';
import { DOCTOR_REPORT_STATUSES, STATUS_AFTER, allowedActions } from './rules';
import { istDateOf } from './slots';

const HOLD_MS = 10 * 60_000;
export const LEAD_MS = 60 * 60_000;

function setStatus(
  c: Scope,
  a: StoredAppointment,
  status: AppointmentStatus,
  actor: Account | null,
): void {
  const at = c.now.toISOString();
  audit(c, actor, `APPOINTMENT_${status}`, 'APPOINTMENT', a.id, {
    changes: { status: { from: a.status, to: status } },
  });
  a.status = status;
  a.statusHistory.push({ status, at, byRole: actor?.role ?? 'SYSTEM' });
  a.version += 1;
  a.updatedAt = at;
  delete a.holdExpiresAt;
}

const slotOf = (db: DemoDb, a: StoredAppointment) =>
  db.slots[a.doctorId]?.find((s) => s.startAt === a.startAt);

function releaseSlot(c: Scope, a: StoredAppointment): void {
  const slot = slotOf(c.db, a);
  if (slot && Date.parse(a.startAt) > c.now.getTime()) slot.status = 'AVAILABLE';
}

const paidPayment = (db: DemoDb, appointmentId: string) =>
  db.payments.find((p) => p.appointmentId === appointmentId && p.razorpayPaymentId);

function refund(
  c: Scope,
  payment: Payment,
  amountPaise: number,
  percent: number | undefined,
  reason: string,
  by: Role | 'SYSTEM',
): Refund {
  const at = c.now.toISOString();
  payment.refundedPaise += amountPaise;
  payment.status = payment.refundedPaise >= payment.amountPaise ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  payment.updatedAt = at;
  const value: Refund = {
    id: newId(),
    paymentId: payment.id,
    appointmentId: payment.appointmentId,
    amountPaise,
    ...(percent === undefined ? {} : { percent }),
    status: 'PROCESSED',
    reason,
    initiatedByRole: by,
    createdAt: at,
    updatedAt: at,
  };
  c.db.refunds.push(value);
  return value;
}

/** What the server's schedulers do: expire unpaid holds and requests nobody answered. */
export function runSchedulers(c: Scope): void {
  const now = c.now.getTime();
  for (const a of c.db.appointments) {
    if (a.status === 'PENDING_PAYMENT' && Date.parse(a.holdExpiresAt ?? a.createdAt) <= now) {
      setStatus(c, a, 'EXPIRED', null);
      releaseSlot(c, a);
    } else if (a.status === 'REQUESTED' && Date.parse(a.startAt) <= now) {
      setStatus(c, a, 'EXPIRED', null);
      const payment = paidPayment(c.db, a.id);
      if (payment) refund(c, payment, payment.amountPaise, 100, 'Doctor did not answer', 'SYSTEM');
      notify(
        c,
        a.patientId,
        'REFUND',
        'Request expired',
        'The doctor did not answer in time. You were refunded in full.',
        a.id,
      );
    }
  }
}

function ownAppointment(c: Context, id = c.params[0]): StoredAppointment {
  const a = found(c.db.appointments.find((x) => x.id === id));
  const mine =
    c.me.role === 'ADMIN' ||
    (c.me.role === 'DOCTOR' && a.doctorId === c.me.id && a.status !== 'PENDING_PAYMENT') ||
    (c.me.role === 'PATIENT' && a.patientId === c.me.id);
  if (!mine) throw notFound();
  return a;
}

function sharedReports(c: Context, a: StoredAppointment) {
  if (c.me.role === 'DOCTOR' && !DOCTOR_REPORT_STATUSES.includes(a.status)) return [];
  return c.db.shares.flatMap((share) => {
    if (share.appointmentId !== a.id) return [];
    const r = c.db.reports.find((x) => x.id === share.reportId && x.status === 'AVAILABLE');
    if (!r) return [];
    return [
      {
        id: r.id,
        title: r.title,
        sizeBytes: r.sizeBytes,
        sharedAt: share.sharedAt,
        ...(r.reportDate ? { reportDate: r.reportDate } : {}),
      },
    ];
  });
}

function appointmentDto(c: Context, a: StoredAppointment, detail = false): Appointment {
  const { reason, cancellation, ...rest } = a;
  const admin = c.me.role === 'ADMIN';
  const dto: Appointment = {
    ...rest,
    ...(cancellation ? { cancellation } : {}),
    ...(admin ? {} : { reason }),
    allowedActions: allowedActions(a, c.me.role, c.now.getTime()),
  };
  if (!detail) return dto;
  if (c.me.role !== 'DOCTOR') {
    dto.payments = c.db.payments.filter((p) => p.appointmentId === a.id);
    dto.refunds = c.db.refunds.filter((r) => r.appointmentId === a.id);
  }
  if (!admin) {
    dto.sharedReports = sharedReports(c, a);
    dto.prescriptions = newestFirst(c.db.prescriptions.filter((p) => p.appointmentId === a.id));
  }
  return dto;
}

function requireAction(c: Context, a: StoredAppointment, action: AppointmentAction): void {
  if (allowedActions(a, c.me.role, c.now.getTime()).includes(action)) return;
  throw new DemoError(
    'INVALID_STATE_TRANSITION',
    'This is no longer possible for this appointment.',
    { currentStatus: a.status },
  );
}

const quoteFor = (c: Context, a: StoredAppointment) =>
  quoteCancellationRefund({
    status: a.status as CancellableStatus,
    cancelledBy: c.me.role,
    startAt: a.startAt,
    now: c.now,
    amountPaidPaise: paidPayment(c.db, a.id)?.amountPaise ?? 0,
  });

export const getAppointment: Handler = (c) => ok(appointmentDto(c, ownAppointment(c), true));

export const listAppointments: Handler = (c) => {
  const { db, me, now, query } = c;
  const upcoming = (query.get('scope') ?? 'upcoming') === 'upcoming';
  const statuses = query.get('status')?.split(',');
  const month = query.get('month') ?? todayInIndia(now).slice(0, 7);
  const isOpen = (a: StoredAppointment) =>
    ['PENDING_PAYMENT', 'REQUESTED', 'CONFIRMED'].includes(a.status);
  const rows = db.appointments.filter((a) => {
    if (statuses && !statuses.includes(a.status)) return false;
    if (me.role === 'ADMIN') return istDateOf(a.startAt).startsWith(month);
    if (isOpen(a) !== upcoming) return false;
    return me.role === 'DOCTOR'
      ? a.doctorId === me.id && a.status !== 'PENDING_PAYMENT'
      : a.patientId === me.id;
  });
  const direction = me.role !== 'ADMIN' && upcoming ? 1 : -1;
  rows.sort((a, b) => direction * a.startAt.localeCompare(b.startAt));
  return page(
    rows.map((a) => appointmentDto(c, a)),
    query,
  );
};

export const bookAppointment: Handler = (c) => {
  const { db, me, now, body } = c;
  const reason = text(body, 'reason', 3, 500);
  const doctor = found(db.doctors.find((d) => d.id === body.doctorId));
  if (doctor.status !== 'ACTIVE') {
    throw new DemoError('BUSINESS_RULE_VIOLATION', 'This doctor is not taking bookings.');
  }
  if (db.appointments.some((a) => a.patientId === me.id && a.status === 'PENDING_PAYMENT')) {
    throw new DemoError(
      'BUSINESS_RULE_VIOLATION',
      'You already have a booking waiting for payment. Pay for it or cancel it first.',
    );
  }
  const slot = db.slots[doctor.id]?.find((s) => s.startAt === body.slotStartAt);
  if (slot?.status !== 'AVAILABLE') {
    throw new DemoError('SLOT_UNAVAILABLE', 'This slot was just booked by someone else.');
  }
  if (Date.parse(slot.startAt) < now.getTime() + LEAD_MS) {
    throw new DemoError('BUSINESS_RULE_VIOLATION', 'This slot starts too soon to be booked.');
  }
  slot.status = 'HELD';
  const at = now.toISOString();
  const a: StoredAppointment = {
    id: newId(),
    patientId: me.id,
    patientName: me.name,
    doctorId: doctor.id,
    doctorName: doctor.name,
    specialty: doctor.specialty,
    startAt: slot.startAt,
    endAt: slot.endAt,
    reason,
    status: 'PENDING_PAYMENT',
    feePaise: doctor.feePaise,
    currency: 'INR',
    holdExpiresAt: new Date(now.getTime() + HOLD_MS).toISOString(),
    statusHistory: [{ status: 'PENDING_PAYMENT', at, byRole: 'PATIENT' }],
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  db.appointments.push(a);
  audit(c, me, 'APPOINTMENT_CREATED', 'APPOINTMENT', a.id);
  return ok(appointmentDto(c, a), 201);
};

const WHAT_HAPPENED: Partial<Record<AppointmentStatus, string>> = {
  CONFIRMED: 'confirmed',
  REJECTED: 'declined',
  CANCELLED: 'cancelled',
  COMPLETED: 'completed',
  NO_SHOW: 'marked as missed',
};

export const actOnAppointment: Handler = (c) => {
  const a = ownAppointment(c);
  const action = c.params[1] as AppointmentAction;
  const status = STATUS_AFTER[action];
  if (!status) throw notFound();
  requireAction(c, a, action);
  checkVersion(a, c.body);

  const wasUnpaid = a.status === 'PENDING_PAYMENT';
  const what = WHAT_HAPPENED[status] ?? 'updated';
  if (action === 'cancel' || action === 'reject') {
    const reason = text(c.body, 'reason', 3, 500);
    const quote = quoteFor(c, a);
    a.cancellation = {
      byRole: c.me.role,
      reason,
      refundPercent: quote.percent,
      refundPaise: quote.refundPaise,
      at: c.now.toISOString(),
    };
    const payment = paidPayment(c.db, a.id);
    if (payment && quote.refundPaise > 0) {
      refund(c, payment, quote.refundPaise, quote.percent, `Appointment ${what}`, c.me.role);
    }
    releaseSlot(c, a);
  }
  setStatus(c, a, status, c.me);

  if (c.me.role !== 'PATIENT') {
    const body = `Your appointment with ${a.doctorName} was ${what}.`;
    notify(c, a.patientId, 'APPOINTMENT_STATUS', `Appointment ${what}`, body, a.id);
  }
  if (c.me.role !== 'DOCTOR' && !wasUnpaid) {
    const body = `The appointment with ${a.patientName} was ${what}.`;
    notify(c, a.doctorId, 'APPOINTMENT_STATUS', `Appointment ${what}`, body, a.id);
  }
  return ok(appointmentDto(c, a));
};

export const cancellationQuote: Handler = (c) => {
  const a = ownAppointment(c);
  const allowed = allowedActions(a, c.me.role, c.now.getTime()).includes('cancel');
  const quote = allowed ? quoteFor(c, a) : { percent: 0, refundPaise: 0, rule: 'UNPAID' };
  return ok({
    allowed,
    newStatus: 'CANCELLED',
    refundPercent: quote.percent,
    refundPaise: quote.refundPaise,
    rule: quote.rule,
    computedAt: c.now.toISOString(),
  });
};

// --- Payments -------------------------------------------------------------------------------

export const createOrder: Handler = (c) => {
  const a = ownAppointment(c);
  requireAction(c, a, 'pay');
  const at = c.now.toISOString();
  let payment = c.db.payments.find((p) => p.appointmentId === a.id && p.status === 'CREATED');
  if (!payment) {
    payment = {
      id: newId(),
      appointmentId: a.id,
      amountPaise: a.feePaise,
      refundedPaise: 0,
      currency: 'INR',
      status: 'CREATED',
      razorpayOrderId: `order_demo_${newId().slice(0, 8)}`,
      createdAt: at,
      updatedAt: at,
    };
    c.db.payments.push(payment);
  }
  const order = {
    paymentId: payment.id,
    razorpayOrderId: payment.razorpayOrderId,
    amountPaise: payment.amountPaise,
    currency: 'INR',
    razorpayKeyId: 'demo',
    holdExpiresAt: a.holdExpiresAt,
    checkoutTimeoutSeconds: 480,
    prefill: { name: c.me.name, email: c.me.email },
  };
  return ok(order, 201);
};

function ownOrder(c: Context) {
  const payment = found(c.db.payments.find((p) => p.razorpayOrderId === c.body.razorpayOrderId));
  return { payment, a: ownAppointment(c, payment.appointmentId) };
}

export const verifyPayment: Handler = (c) => {
  const { payment, a } = ownOrder(c);
  if (payment.status === 'CREATED') {
    if (a.status !== 'PENDING_PAYMENT') {
      throw new DemoError('HOLD_EXPIRED', 'The 10-minute hold on this slot has ended.');
    }
    payment.status = 'CAPTURED';
    payment.razorpayPaymentId = text(c.body, 'razorpayPaymentId', 1, 60);
    payment.updatedAt = c.now.toISOString();
    const slot = slotOf(c.db, a);
    if (slot) slot.status = 'BOOKED';
    setStatus(c, a, 'REQUESTED', null);
    audit(c, c.me, 'PAYMENT_CAPTURED', 'PAYMENT', payment.id);
    const toPatient = `Your request was sent to ${a.doctorName}.`;
    notify(c, a.patientId, 'PAYMENT', 'Payment received', toPatient, a.id);
    const toDoctor = `${a.patientName} is waiting for your answer.`;
    notify(c, a.doctorId, 'APPOINTMENT_STATUS', 'New appointment request', toDoctor, a.id);
  }
  return ok({ payment, appointment: appointmentDto(c, a), outcome: 'REQUESTED' });
};

export const failPayment: Handler = (c) => {
  const { payment } = ownOrder(c);
  if (payment.status === 'CREATED') {
    payment.status = 'FAILED';
    payment.failureReason = c.body.description
      ? text(c.body, 'description', 1, 300)
      : 'Payment failed';
    payment.updatedAt = c.now.toISOString();
  }
  return ok(payment);
};

export const listPayments: Handler = ({ db, me, query }) => {
  const month = query.get('month');
  const mine = new Set(db.appointments.filter((a) => a.patientId === me.id).map((a) => a.id));
  const rows = db.payments.filter((p) =>
    me.role === 'ADMIN'
      ? !month || istDateOf(p.createdAt).startsWith(month)
      : mine.has(p.appointmentId),
  );
  return page(newestFirst(rows), query);
};

export const manualRefund: Handler = (c) => {
  const payment = found(c.db.payments.find((p) => p.id === c.params[0]));
  const left = payment.razorpayPaymentId ? payment.amountPaise - payment.refundedPaise : 0;
  const amount = c.body.amountPaise === undefined ? left : Number(c.body.amountPaise);
  const reason = text(c.body, 'reason', 3, 300);
  if (!Number.isInteger(amount) || amount < 1 || amount > left) {
    throw new DemoError('BUSINESS_RULE_VIOLATION', 'The refund is larger than the amount left.');
  }
  const value = refund(c, payment, amount, undefined, reason, 'ADMIN');
  audit(c, c.me, 'PAYMENT_REFUNDED', 'PAYMENT', payment.id);
  const a = found(c.db.appointments.find((x) => x.id === payment.appointmentId));
  const body = 'A refund was issued for your appointment.';
  notify(c, a.patientId, 'REFUND', 'Refund issued', body, a.id);
  return ok(value, 202);
};

// --- Shared reports -------------------------------------------------------------------------

export const shareReport: Handler = (c) => {
  const a = ownAppointment(c);
  requireAction(c, a, 'share-report');
  const report = found(
    c.db.reports.find(
      (r) => r.id === c.body.reportId && r.patientId === c.me.id && r.status === 'AVAILABLE',
    ),
  );
  if (!c.db.shares.some((s) => s.appointmentId === a.id && s.reportId === report.id)) {
    c.db.shares.push({ appointmentId: a.id, reportId: report.id, sharedAt: c.now.toISOString() });
    audit(c, c.me, 'REPORT_SHARED', 'REPORT', report.id);
    if (a.status !== 'PENDING_PAYMENT') {
      const body = `${a.patientName} shared a report for an appointment.`;
      notify(c, a.doctorId, 'REPORT_SHARED', 'Report shared', body, a.id);
    }
  }
  return ok(
    sharedReports(c, a).find((r) => r.id === report.id),
    201,
  );
};

export const unshareReport: Handler = (c) => {
  const a = ownAppointment(c);
  const reportId = c.params[1] ?? '';
  c.db.shares = c.db.shares.filter((s) => !(s.appointmentId === a.id && s.reportId === reportId));
  audit(c, c.me, 'REPORT_UNSHARED', 'REPORT', reportId);
  return ok(null);
};

// --- Prescriptions --------------------------------------------------------------------------

function prescriptionFields(body: Body) {
  const medicines = (
    Array.isArray(body.medicines) ? body.medicines : []
  ) as Prescription['medicines'];
  if (medicines.length < 1 || medicines.length > 30) {
    throw new DemoError('VALIDATION_ERROR', 'Add 1 to 30 medicines.');
  }
  return {
    diagnosis: text(body, 'diagnosis', 1, 500),
    medicines,
    ...(body.advice ? { advice: text(body, 'advice', 1, 2000) } : {}),
    ...(body.followUpDate ? { followUpDate: text(body, 'followUpDate', 10, 10) } : {}),
  };
}

export const createPrescription: Handler = (c) => {
  const a = ownAppointment(c);
  requireAction(c, a, 'prescribe');
  const at = c.now.toISOString();
  const rx: Prescription = {
    id: newId(),
    appointmentId: a.id,
    doctorId: a.doctorId,
    doctorName: a.doctorName,
    patientId: a.patientId,
    patientName: a.patientName,
    ...prescriptionFields(c.body),
    status: 'ACTIVE',
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  c.db.prescriptions.push(rx);
  audit(c, c.me, 'PRESCRIPTION_CREATED', 'PRESCRIPTION', rx.id);
  const body = `${a.doctorName} added a prescription.`;
  notify(c, a.patientId, 'PRESCRIPTION', 'New prescription', body, a.id);
  return ok(rx, 201);
};

export const changePrescription =
  (revoke: boolean): Handler =>
  (c) => {
    const a = ownAppointment(c);
    const rx = found(
      c.db.prescriptions.find((p) => p.id === c.params[1] && p.appointmentId === a.id),
    );
    if (rx.status !== 'ACTIVE') {
      throw new DemoError('INVALID_STATE_TRANSITION', 'This prescription was already revoked.');
    }
    if (revoke) rx.status = 'REVOKED';
    else {
      checkVersion(rx, c.body);
      const fields = prescriptionFields(c.body);
      delete rx.advice;
      delete rx.followUpDate;
      Object.assign(rx, fields);
    }
    rx.version += 1;
    rx.updatedAt = c.now.toISOString();
    const word = revoke ? 'revoked' : 'updated';
    audit(c, c.me, `PRESCRIPTION_${word.toUpperCase()}`, 'PRESCRIPTION', rx.id);
    const body = `${rx.doctorName} ${word} a prescription.`;
    notify(c, rx.patientId, 'PRESCRIPTION', `Prescription ${word}`, body, a.id);
    return ok(rx);
  };
