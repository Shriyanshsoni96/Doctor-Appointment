import type { AppointmentAction, AppointmentStatus, Role } from '@careloop/shared';
import type { StoredAppointment } from './db';

/**
 * Demo stand-in for the Phase 3 appointment state machine (DATABASE.md §6.1). It exists only
 * so the demo API can answer like the real one; screens never import it. They read
 * `allowedActions` from the response. Delete src/demo once the backend serves these routes.
 */
export function allowedActions(a: StoredAppointment, role: Role, now: number): AppointmentAction[] {
  const started = now >= Date.parse(a.startAt);
  if (role === 'PATIENT') {
    if (a.status === 'PENDING_PAYMENT') return ['pay', 'cancel', 'share-report'];
    if (a.status === 'REQUESTED' || a.status === 'CONFIRMED') return ['cancel', 'share-report'];
    return [];
  }
  if (role === 'DOCTOR') {
    if (a.status === 'REQUESTED') return started ? ['reject'] : ['accept', 'reject'];
    if (a.status === 'CONFIRMED') {
      const actions: AppointmentAction[] = started ? ['complete', 'no-show'] : [];
      if (now < Date.parse(a.endAt)) actions.push('cancel');
      return [...actions, 'prescribe'];
    }
    return a.status === 'COMPLETED' ? ['prescribe'] : [];
  }
  return a.status === 'REQUESTED' || a.status === 'CONFIRMED' ? ['cancel'] : [];
}

export const STATUS_AFTER: Partial<Record<AppointmentAction, AppointmentStatus>> = {
  accept: 'CONFIRMED',
  reject: 'REJECTED',
  cancel: 'CANCELLED',
  complete: 'COMPLETED',
  'no-show': 'NO_SHOW',
};

/** Statuses in which the doctor may open shared reports (DATABASE.md §7.2). */
export const DOCTOR_REPORT_STATUSES: readonly AppointmentStatus[] = [
  'REQUESTED',
  'CONFIRMED',
  'COMPLETED',
];
