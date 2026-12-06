import { describe, expect, it } from 'vitest';
import {
  FULL_REFUND_NOTICE_MS,
  quoteCancellationRefund,
  type RefundQuoteInput,
} from './refund-policy.js';

const START = '2027-01-10T10:00:00.000Z';
const startMs = Date.parse(START);
const at = (msBeforeStart: number): Date => new Date(startMs - msBeforeStart);
const HOUR = 60 * 60 * 1000;

function input(overrides: Partial<RefundQuoteInput>): RefundQuoteInput {
  return {
    status: 'CONFIRMED',
    cancelledBy: 'PATIENT',
    startAt: START,
    now: at(48 * HOUR),
    amountPaidPaise: 50_000,
    ...overrides,
  };
}

describe('quoteCancellationRefund', () => {
  describe('PENDING_PAYMENT (nothing paid)', () => {
    it('requires no refund when the patient cancels before payment', () => {
      expect(
        quoteCancellationRefund(input({ status: 'PENDING_PAYMENT', amountPaidPaise: 0 })),
      ).toEqual({ rule: 'UNPAID', percent: 0, refundPaise: 0 });
    });
  });

  describe('REQUESTED (paid, doctor has not accepted) — decision B3', () => {
    it.each([
      ['more than 24 h before start', 72 * HOUR],
      ['less than 24 h before start', 2 * HOUR],
      ['after the start time', -1 * HOUR],
    ])('refunds 100 %% when the patient cancels %s', (_label, msBefore) => {
      expect(quoteCancellationRefund(input({ status: 'REQUESTED', now: at(msBefore) }))).toEqual({
        rule: 'NOT_ACCEPTED',
        percent: 100,
        refundPaise: 50_000,
      });
    });
  });

  describe('CONFIRMED, cancelled by the patient (D9)', () => {
    it('refunds 100 % more than 24 h before start', () => {
      expect(quoteCancellationRefund(input({ now: at(25 * HOUR) }))).toMatchObject({
        rule: 'PATIENT_24H_PLUS',
        percent: 100,
        refundPaise: 50_000,
      });
    });

    it('refunds 100 % at exactly 24 h before start (boundary)', () => {
      expect(quoteCancellationRefund(input({ now: at(FULL_REFUND_NOTICE_MS) })).percent).toBe(100);
    });

    it('refunds 50 % one millisecond inside the 24 h window', () => {
      expect(quoteCancellationRefund(input({ now: at(FULL_REFUND_NOTICE_MS - 1) }))).toMatchObject({
        rule: 'PATIENT_UNDER_24H',
        percent: 50,
        refundPaise: 25_000,
      });
    });

    it('refunds 50 % one millisecond before start', () => {
      expect(quoteCancellationRefund(input({ now: at(1) })).percent).toBe(50);
    });

    it('refunds 0 % exactly at start (boundary)', () => {
      expect(quoteCancellationRefund(input({ now: at(0) }))).toEqual({
        rule: 'PATIENT_AFTER_START',
        percent: 0,
        refundPaise: 0,
      });
    });

    it('refunds 0 % after start', () => {
      expect(quoteCancellationRefund(input({ now: at(-30 * 60 * 1000) })).percent).toBe(0);
    });

    it('rounds a 50 % refund of an odd amount down to whole paise', () => {
      const result = quoteCancellationRefund(input({ now: at(HOUR), amountPaidPaise: 50_001 }));
      expect(result.refundPaise).toBe(25_000);
    });
  });

  describe('CONFIRMED, cancelled by doctor or admin', () => {
    it.each([24 * HOUR, HOUR, -HOUR])(
      'doctor cancel refunds 100 %% (%i ms before start)',
      (msBefore) => {
        expect(
          quoteCancellationRefund(input({ cancelledBy: 'DOCTOR', now: at(msBefore) })),
        ).toEqual({ rule: 'DOCTOR', percent: 100, refundPaise: 50_000 });
      },
    );

    it('admin cancel refunds 100 %', () => {
      expect(quoteCancellationRefund(input({ cancelledBy: 'ADMIN', now: at(HOUR) }))).toEqual({
        rule: 'ADMIN',
        percent: 100,
        refundPaise: 50_000,
      });
    });
  });

  describe('input validation', () => {
    it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
      'rejects invalid amount %s',
      (amountPaidPaise) => {
        expect(() => quoteCancellationRefund(input({ amountPaidPaise }))).toThrow(RangeError);
      },
    );

    it('rejects an invalid startAt', () => {
      expect(() => quoteCancellationRefund(input({ startAt: 'not-a-date' }))).toThrow(RangeError);
    });

    it('rejects an invalid now', () => {
      expect(() => quoteCancellationRefund(input({ now: new Date(Number.NaN) }))).toThrow(
        RangeError,
      );
    });
  });
});
