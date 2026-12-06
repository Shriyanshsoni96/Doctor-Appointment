/**
 * Shared enumerations. Values match docs/API_SPEC.md and docs/DATABASE.md.
 * Each enum is a readonly tuple (usable by zod) plus a derived union type.
 */

export const ROLES = ['ADMIN', 'DOCTOR', 'PATIENT'] as const;
export type Role = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'DISABLED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const GENDERS = ['MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED'] as const;
export type Gender = (typeof GENDERS)[number];

/** Main path: PENDING_PAYMENT → REQUESTED → CONFIRMED → COMPLETED. Transition rules live in the backend only. */
export const APPOINTMENT_STATUSES = [
  'PENDING_PAYMENT',
  'REQUESTED',
  'CONFIRMED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
  'NO_SHOW',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Actions the backend may list in `allowedActions` for the current caller. */
export const APPOINTMENT_ACTIONS = [
  'pay',
  'accept',
  'reject',
  'cancel',
  'complete',
  'no-show',
  'share-report',
  'prescribe',
] as const;
export type AppointmentAction = (typeof APPOINTMENT_ACTIONS)[number];

export const SLOT_STATUSES = ['AVAILABLE', 'HELD', 'BOOKED', 'BLOCKED'] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'CREATED',
  'CAPTURED',
  'FAILED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Why a cancellation got its refund percentage (cancellation quote + Refund records). Rules: backend only. */
export const REFUND_RULES = [
  'UNPAID',
  'NOT_ACCEPTED',
  'PATIENT_24H_PLUS',
  'PATIENT_UNDER_24H',
  'PATIENT_AFTER_START',
  'DOCTOR',
  'ADMIN',
] as const;
export type RefundRule = (typeof REFUND_RULES)[number];

export const REFUND_STATUSES = ['PENDING', 'PROCESSED', 'FAILED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const REPORT_STATUSES = ['PENDING_UPLOAD', 'AVAILABLE', 'REJECTED', 'DELETED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const PRESCRIPTION_STATUSES = ['ACTIVE', 'REVOKED'] as const;
export type PrescriptionStatus = (typeof PRESCRIPTION_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  'APPOINTMENT_STATUS',
  'PAYMENT',
  'REFUND',
  'PRESCRIPTION',
  'REPORT_SHARED',
  'SYSTEM',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CURRENCY = 'INR' as const;
export type Currency = typeof CURRENCY;

/** Type guard for values coming from untrusted sources (e.g. token claims). */
export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
