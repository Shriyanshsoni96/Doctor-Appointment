import type {
  Account,
  Appointment,
  AuditLog,
  DoctorProfile,
  Notification,
  Payment,
  Prescription,
  Refund,
  Report,
  Slot,
  WeeklySchedule,
} from '@careloop/shared';
import { createSeed } from './seed';

export type StoredAppointment = Omit<
  Appointment,
  'allowedActions' | 'payments' | 'refunds' | 'sharedReports' | 'prescriptions' | 'reason'
> & { reason: string };
export type StoredReport = Omit<Report, 'sharedAppointmentIds'> & { patientId: string };

export interface DemoDb {
  seededAt: string;
  accounts: Account[];
  /** SHA-256 per user id, only for people who changed the password or signed up in the demo. */
  passwordHashes: Record<string, string>;
  doctors: DoctorProfile[];
  schedules: Record<string, WeeklySchedule>;
  slots: Record<string, Slot[]>;
  appointments: StoredAppointment[];
  payments: Payment[];
  refunds: Refund[];
  reports: StoredReport[];
  shares: { appointmentId: string; reportId: string; sharedAt: string }[];
  prescriptions: Prescription[];
  notifications: (Notification & { userId: string })[];
  audit: AuditLog[];
}

export const DEMO_DB_KEY = 'careloop.demo.v1';
/** Sample dates are relative to the day of seeding, so old data is replaced. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function loadDb(): DemoDb {
  try {
    const stored = JSON.parse(localStorage.getItem(DEMO_DB_KEY) ?? 'null') as DemoDb | null;
    if (stored && Date.now() - Date.parse(stored.seededAt) < MAX_AGE_MS) return stored;
  } catch {
    // Unreadable data: start again from the sample data.
  }
  const fresh = createSeed(new Date());
  saveDb(fresh);
  return fresh;
}

export function saveDb(db: DemoDb): void {
  localStorage.setItem(DEMO_DB_KEY, JSON.stringify(db));
}

export function resetDb(): void {
  localStorage.removeItem(DEMO_DB_KEY);
}
