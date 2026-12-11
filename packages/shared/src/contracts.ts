import type {
  AppointmentAction,
  AppointmentStatus,
  Currency,
  NotificationType,
  PaymentStatus,
  PrescriptionStatus,
  RefundRule,
  RefundStatus,
  ReportStatus,
  Role,
  SlotStatus,
} from './enums.js';
import type { Account } from './schemas/account.js';
import type { ReportContentType, ReportRejectReason } from './schemas/report.js';

/**
 * Response shapes from docs/API_SPEC.md §4 for the endpoints of Phases 2–8. Types only: each
 * phase adds the matching zod request schemas together with its backend endpoints.
 */

export const SLOT_MINUTES = [15, 20, 30] as const;
export type SlotMinutes = (typeof SLOT_MINUTES)[number];

export const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface DoctorProfile {
  id: string;
  name: string;
  specialty: string;
  city: string;
  qualifications: string[];
  experienceYears: number;
  feePaise: number;
  currency: Currency;
  bio?: string;
  slotMinutes: SlotMinutes;
  status: 'ACTIVE' | 'INACTIVE';
  version: number;
}

export type DoctorCard = Pick<
  DoctorProfile,
  'id' | 'name' | 'specialty' | 'city' | 'experienceYears' | 'feePaise' | 'qualifications'
>;

export interface Slot {
  startAt: string;
  endAt: string;
  status: SlotStatus;
}

/** Times are IST local `HH:mm`. */
export interface WeeklySchedule {
  days: { weekday: Weekday; windows: { start: string; end: string }[] }[];
  version?: number;
}

export interface Refund {
  id: string;
  paymentId: string;
  appointmentId: string;
  amountPaise: number;
  percent?: number;
  status: RefundStatus;
  reason: string;
  /** SYSTEM: an automatic refund, e.g. the doctor never answered. */
  initiatedByRole: Role | 'SYSTEM';
  razorpayRefundId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  appointmentId: string;
  amountPaise: number;
  refundedPaise: number;
  currency: Currency;
  status: PaymentStatus;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentOrder {
  paymentId: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: Currency;
  razorpayKeyId: string;
  holdExpiresAt: string;
  checkoutTimeoutSeconds: number;
  prefill: { name: string; email: string };
}

export interface Report {
  id: string;
  title: string;
  fileName: string;
  contentType: ReportContentType;
  sizeBytes: number;
  reportDate?: string;
  status: ReportStatus;
  rejectReason?: ReportRejectReason;
  sharedAppointmentIds: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReportSummary {
  id: string;
  title: string;
  reportDate?: string;
  sizeBytes: number;
  sharedAt: string;
}

/** What an admin may see of a report (D8): never its title, file name or URL. */
export interface AdminReportMetadata {
  id: string;
  status: ReportStatus;
  sizeBytes: number;
  contentType: ReportContentType;
  shareCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReportUpload {
  report: Report;
  upload: { method: 'PUT'; url: string; headers: Record<string, string> };
  expiresInSeconds: number;
}

export interface Medicine {
  name: string;
  dosage: string;
  frequency: string;
  durationDays: number;
  instructions?: string;
}

export interface Prescription {
  id: string;
  appointmentId: string;
  doctorId: string;
  doctorName: string;
  patientId: string;
  patientName: string;
  diagnosis: string;
  medicines: Medicine[];
  advice?: string;
  followUpDate?: string;
  status: PrescriptionStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Appointment {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  specialty: string;
  startAt: string;
  endAt: string;
  /** Absent for admins (API_SPEC §7). */
  reason?: string;
  status: AppointmentStatus;
  feePaise: number;
  currency: Currency;
  holdExpiresAt?: string;
  cancellation?: {
    byRole: Role | 'SYSTEM';
    reason: string;
    refundPercent: number;
    refundPaise: number;
    at: string;
  };
  statusHistory: { status: AppointmentStatus; at: string; byRole: Role | 'SYSTEM' }[];
  /** Decided by the server for this caller, now. Clients never work these out themselves. */
  allowedActions: AppointmentAction[];
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Detail endpoint only. */
  payments?: Payment[];
  refunds?: Refund[];
  sharedReports?: ReportSummary[];
  prescriptions?: Prescription[];
}

export interface CancellationQuote {
  allowed: boolean;
  newStatus: 'CANCELLED';
  refundPercent: 0 | 50 | 100;
  refundPaise: number;
  rule: RefundRule;
  computedAt: string;
}

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: string;
  entityId: string;
  read: boolean;
  createdAt: string;
}

export interface AdminUserDetail {
  account: Account;
  doctorProfile?: DoctorProfile;
  counts: { appointments: number; reports: number };
}

export interface AnalyticsSummary {
  appointments: { total: number; byStatus: Partial<Record<AppointmentStatus, number>> };
  revenuePaise: number;
  refundsPaise: number;
  newPatients: number;
  activeDoctors: number;
  topSpecialties: { specialty: string; count: number }[];
}

export interface AnalyticsDay {
  date: string;
  bookings: number;
  completed: number;
  cancelled: number;
  revenuePaise: number;
  refundsPaise: number;
  newPatients: number;
}

export interface AuditLog {
  id: string;
  at: string;
  actorId: string;
  actorRole: Role | 'SYSTEM';
  action: string;
  entityType: string;
  entityId: string;
  changes?: Record<string, { from: string; to: string }>;
  fields?: string[];
  requestId: string;
  sourceIp: string;
}
