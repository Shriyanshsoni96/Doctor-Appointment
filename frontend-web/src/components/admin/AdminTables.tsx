'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  APPOINTMENT_STATUSES,
  todayInIndia,
  type Appointment,
  type AuditLog,
  type Payment,
} from '@careloop/shared';
import { ReasonDialog } from '@/components/appointments/ReasonDialog';
import { PaymentBadge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { SelectField } from '@/components/ui/Inputs';
import { ListView, Table } from '@/components/ui/ListView';
import { errorText, idempotencyKey, useAction, useList } from '@/lib/api/hooks';
import { STATUS_LABEL, formatDateTime, formatMoney, humanize } from '@/lib/format';

const LINK = 'whitespace-nowrap text-teal-700 hover:underline dark:text-teal-400';

function MonthField({ value, onChange }: { value: string; onChange: (month: string) => void }) {
  return (
    <Field
      label="Month"
      type="month"
      value={value}
      onChange={(e) => onChange(e.target.value || value)}
    />
  );
}
const useMonth = () => useState(() => todayInIndia().slice(0, 7));

export function AdminAppointments() {
  const [month, setMonth] = useMonth();
  const [status, setStatus] = useState('');
  const list = useList<Appointment>('/appointments', { month, status: status || undefined });
  return (
    <>
      <PageHeader
        title="Appointments"
        action={
          <div className="flex gap-3">
            <MonthField value={month} onChange={setMonth} />
            <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Any</option>
              {APPOINTMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </SelectField>
          </div>
        }
      />
      <ListView list={list} empty="No appointments match.">
        {(items) => (
          <Table
            caption="Appointments"
            head={['Time', 'Patient', 'Doctor', 'Fee', 'Status', 'Details']}
          >
            {items.map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap">{formatDateTime(a.startAt)}</td>
                <td>{a.patientName}</td>
                <td>{a.doctorName}</td>
                <td>{formatMoney(a.feePaise)}</td>
                <td>
                  <StatusBadge status={a.status} />
                </td>
                <td>
                  <Link href={`/admin/appointments/${a.id}`} className={LINK}>
                    View
                  </Link>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </ListView>
    </>
  );
}

export function AdminPayments() {
  const [month, setMonth] = useMonth();
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const list = useList<Payment>('/payments', { month });
  return (
    <>
      <PageHeader title="Payments" action={<MonthField value={month} onChange={setMonth} />} />
      <ListView list={list} empty="No payments this month.">
        {(items) => (
          <Table
            caption="Payments"
            head={['Date', 'Amount', 'Refunded', 'Status', 'Payment ID', 'Appointment', 'Refund']}
          >
            {items.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap">{formatDateTime(p.createdAt)}</td>
                <td>{formatMoney(p.amountPaise)}</td>
                <td>{p.refundedPaise > 0 ? formatMoney(p.refundedPaise) : 'None'}</td>
                <td>
                  <PaymentBadge status={p.status} />
                </td>
                <td className="font-mono text-xs">{p.razorpayPaymentId ?? p.razorpayOrderId}</td>
                <td>
                  <Link href={`/admin/appointments/${p.appointmentId}`} className={LINK}>
                    View
                  </Link>
                </td>
                <td>
                  {p.status === 'CAPTURED' || p.status === 'PARTIALLY_REFUNDED' ? (
                    <Button variant="link" onClick={() => setRefunding(p)}>
                      Refund
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </ListView>
      {refunding ? <RefundDialog payment={refunding} onClose={() => setRefunding(null)} /> : null}
    </>
  );
}

function RefundDialog({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const left = payment.amountPaise - payment.refundedPaise;
  const [rupees, setRupees] = useState(String(left / 100));
  const refund = useAction((api, reason: string) =>
    api.send('POST', `/payments/${payment.id}/refund`, {
      body: { amountPaise: Math.round(Number(rupees) * 100), reason },
      idempotencyKey: idempotencyKey(),
    }),
  );
  return (
    <ReasonDialog
      title="Refund this payment?"
      confirmLabel="Refund"
      busy={refund.isPending}
      error={refund.error ? errorText(refund.error) : null}
      onConfirm={(reason) => refund.mutate(reason, { onSuccess: onClose })}
      onClose={onClose}
    >
      <Field
        label="Amount (₹)"
        type="number"
        required
        min={1}
        step="0.01"
        max={left / 100}
        hint={`Up to ${formatMoney(left)} is left`}
        value={rupees}
        onChange={(e) => setRupees(e.target.value)}
      />
    </ReasonDialog>
  );
}

const ENTITY_TYPES = ['APPOINTMENT', 'PAYMENT', 'REPORT', 'PRESCRIPTION', 'USER', 'DOCTOR'];

function whatChanged(log: AuditLog): string {
  if (log.changes) {
    return Object.entries(log.changes)
      .map(([field, { from, to }]) => `${field}: ${humanize(from)} to ${humanize(to)}`)
      .join(', ');
  }
  return log.fields?.join(', ') ?? '';
}

export function AuditLogTable() {
  const [date, setDate] = useState('');
  const [entityType, setEntityType] = useState('');
  const list = useList<AuditLog>('/admin/audit-logs', {
    date: date || undefined,
    entityType: entityType || undefined,
  });
  return (
    <>
      <PageHeader
        title="Audit log"
        description="Who did what, and when. It never contains medical details."
        action={
          <div className="flex gap-3">
            <Field label="Day" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <SelectField
              label="Type"
              value={entityType}
              onChange={(e) => setEntityType(e.target.value)}
            >
              <option value="">Any</option>
              {ENTITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)}
                </option>
              ))}
            </SelectField>
          </div>
        }
      />
      <ListView list={list} empty="No entries match.">
        {(items) => (
          <Table caption="Audit log" head={['Time', 'By', 'Action', 'Changes', 'Record ID']}>
            {items.map((log) => (
              <tr key={log.id}>
                <td className="whitespace-nowrap">{formatDateTime(log.at)}</td>
                <td>{humanize(log.actorRole)}</td>
                <td>{humanize(log.action)}</td>
                <td>{whatChanged(log)}</td>
                <td className="font-mono text-xs">{log.entityId.slice(0, 13)}</td>
              </tr>
            ))}
          </Table>
        )}
      </ListView>
    </>
  );
}
