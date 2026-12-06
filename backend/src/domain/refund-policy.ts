import type { AppointmentStatus, RefundRule, Role } from '@medicare/shared';

/**
 * Refund policy for cancellations (D9 + B3, docs/DATABASE.md §6.1).
 *
 * Pure function: it decides only HOW MUCH is refunded. Whether a cancellation is allowed
 * at all (who may cancel which status) is the appointment state machine's job (Phase 3).
 *
 * | Status when cancelled | Cancelled by    | Refund                                           |
 * |-----------------------|-----------------|--------------------------------------------------|
 * | PENDING_PAYMENT       | anyone          | none — nothing was paid                          |
 * | REQUESTED             | anyone          | 100 % — the doctor never accepted (B3)           |
 * | CONFIRMED             | DOCTOR / ADMIN  | 100 %                                            |
 * | CONFIRMED             | PATIENT         | ≥ 24 h before start 100 %, < 24 h 50 %, from start 0 % |
 *
 * Boundaries: exactly 24 h before start → 100 %; exactly at start → 0 %.
 * `now` must be server time when the request is processed, never a client timestamp.
 */

export const FULL_REFUND_NOTICE_MS = 24 * 60 * 60 * 1000;

export type CancellableStatus = Extract<
  AppointmentStatus,
  'PENDING_PAYMENT' | 'REQUESTED' | 'CONFIRMED'
>;

export type RefundPercent = 0 | 50 | 100;

export interface RefundQuoteInput {
  status: CancellableStatus;
  cancelledBy: Role;
  /** ISO-8601 UTC start of the appointment. */
  startAt: string;
  /** Server time at processing (from Clock). */
  now: Date;
  /** Amount captured for this appointment, integer paise. */
  amountPaidPaise: number;
}

export interface RefundQuote {
  rule: RefundRule;
  percent: RefundPercent;
  refundPaise: number;
}

function quote(rule: RefundRule, percent: RefundPercent, amountPaidPaise: number): RefundQuote {
  return { rule, percent, refundPaise: Math.floor((amountPaidPaise * percent) / 100) };
}

export function quoteCancellationRefund(input: RefundQuoteInput): RefundQuote {
  const { status, cancelledBy, now, amountPaidPaise } = input;

  if (!Number.isSafeInteger(amountPaidPaise) || amountPaidPaise < 0) {
    throw new RangeError('amountPaidPaise must be a non-negative integer');
  }
  const startMs = Date.parse(input.startAt);
  if (Number.isNaN(startMs) || Number.isNaN(now.getTime())) {
    throw new RangeError('startAt and now must be valid dates');
  }

  if (status === 'PENDING_PAYMENT') return quote('UNPAID', 0, 0);
  if (status === 'REQUESTED') return quote('NOT_ACCEPTED', 100, amountPaidPaise);

  // CONFIRMED
  if (cancelledBy === 'DOCTOR') return quote('DOCTOR', 100, amountPaidPaise);
  if (cancelledBy === 'ADMIN') return quote('ADMIN', 100, amountPaidPaise);

  const msUntilStart = startMs - now.getTime();
  if (msUntilStart >= FULL_REFUND_NOTICE_MS) return quote('PATIENT_24H_PLUS', 100, amountPaidPaise);
  if (msUntilStart > 0) return quote('PATIENT_UNDER_24H', 50, amountPaidPaise);
  return quote('PATIENT_AFTER_START', 0, amountPaidPaise);
}
