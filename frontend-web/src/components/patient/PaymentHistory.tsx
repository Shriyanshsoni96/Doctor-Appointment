'use client';

import Link from 'next/link';
import type { Payment } from '@careloop/shared';
import { PaymentBadge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/Card';
import { ListView, Table } from '@/components/ui/ListView';
import { useList } from '@/lib/api/hooks';
import { formatDateTime, formatMoney } from '@/lib/format';

export function PaymentHistory() {
  const payments = useList<Payment>('/payments');
  return (
    <>
      <PageHeader title="Payments" />
      <ListView list={payments} empty="No payments yet.">
        {(items) => (
          <Table
            caption="Payments"
            head={['Date', 'Amount', 'Refunded', 'Status', 'Payment ID', '']}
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
                  <Link
                    href={`/patient/appointments/${p.appointmentId}`}
                    className="whitespace-nowrap text-teal-700 hover:underline dark:text-teal-400"
                  >
                    View appointment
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
