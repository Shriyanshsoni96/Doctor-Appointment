import type { AppointmentStatus, PaymentStatus } from '@careloop/shared';
import { PAYMENT_LABEL, STATUS_LABEL } from '@/lib/format';

const TONES = {
  neutral: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200',
  good: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  wait: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  info: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
  bad: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

const STATUS_TONE: Record<AppointmentStatus, Tone> = {
  PENDING_PAYMENT: 'wait',
  REQUESTED: 'wait',
  CONFIRMED: 'good',
  COMPLETED: 'info',
  REJECTED: 'bad',
  CANCELLED: 'bad',
  EXPIRED: 'neutral',
  NO_SHOW: 'neutral',
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

const PAYMENT_TONE: Record<PaymentStatus, Tone> = {
  CREATED: 'wait',
  CAPTURED: 'good',
  FAILED: 'bad',
  PARTIALLY_REFUNDED: 'info',
  REFUNDED: 'info',
};

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  return <Badge tone={PAYMENT_TONE[status]}>{PAYMENT_LABEL[status]}</Badge>;
}
