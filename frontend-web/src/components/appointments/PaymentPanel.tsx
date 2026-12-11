'use client';

import { useEffect, useState } from 'react';
import type { Appointment, PaymentOrder } from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { DEMO_MODE } from '@/demo/accounts';
import { errorText, idempotencyKey, useAction } from '@/lib/api/hooks';
import { formatMoney } from '@/lib/format';

function useSecondsLeft(until: string): number | null {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    const update = () =>
      setSeconds(Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000)));
    const first = setTimeout(update, 0);
    const timer = setInterval(update, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [until]);
  return seconds;
}

/**
 * Pay for a held slot (PAT-4). The amount always comes from the server's order. Razorpay
 * checkout is connected in Phase 4; demo mode uses a clearly labelled test checkout instead.
 */
export function PaymentPanel({ appointment }: { appointment: Appointment }) {
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const seconds = useSecondsLeft(appointment.holdExpiresAt ?? appointment.createdAt);
  const start = useAction((api) =>
    api.send<PaymentOrder>('POST', `/appointments/${appointment.id}/payments`, {
      idempotencyKey: idempotencyKey(),
    }),
  );

  return (
    <Card title="Pay to send your request">
      <p>
        Your slot is held while you pay.{' '}
        {seconds === null ? null : (
          <span className="font-medium tabular-nums">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} left
          </span>
        )}
      </p>
      {start.error ? <Alert>{errorText(start.error)}</Alert> : null}
      {DEMO_MODE ? (
        <div>
          <Button
            busy={start.isPending}
            disabled={seconds === 0}
            onClick={() => start.mutate(undefined, { onSuccess: setOrder })}
          >
            Pay {formatMoney(appointment.feePaise)}
          </Button>
        </div>
      ) : (
        <Alert tone="info">Online payment is not available yet.</Alert>
      )}
      {order ? <TestCheckout order={order} onClose={() => setOrder(null)} /> : null}
    </Card>
  );
}

function TestCheckout({ order, onClose }: { order: PaymentOrder; onClose: () => void }) {
  const { razorpayOrderId } = order;
  const pay = useAction((api) =>
    api.send('POST', '/payments/verify', {
      body: {
        razorpayOrderId,
        razorpayPaymentId: `pay_demo_${crypto.randomUUID().slice(0, 8)}`,
        razorpaySignature: 'demo',
      },
    }),
  );
  const fail = useAction((api) =>
    api.send('POST', '/payments/failure', {
      body: { razorpayOrderId, description: 'Test payment declined' },
    }),
  );
  const busy = pay.isPending || fail.isPending;
  const error = pay.error ?? fail.error;
  return (
    <Dialog title="Test checkout" onClose={onClose}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        This stands in for the payment provider. No card is needed and no money moves.
      </p>
      <dl className="grid grid-cols-[6rem_1fr] items-baseline gap-y-1 text-sm">
        <dt>Amount</dt>
        <dd className="text-lg font-semibold">{formatMoney(order.amountPaise)}</dd>
        <dt>Order</dt>
        <dd className="font-mono">{razorpayOrderId}</dd>
        <dt>Paid by</dt>
        <dd>{order.prefill.name}</dd>
      </dl>
      {error ? <Alert>{errorText(error)}</Alert> : null}
      <div className="flex flex-wrap justify-end gap-3">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => fail.mutate(undefined, { onSuccess: onClose })}
        >
          Make it fail
        </Button>
        <Button
          busy={pay.isPending}
          disabled={busy}
          onClick={() => pay.mutate(undefined, { onSuccess: onClose })}
        >
          Pay {formatMoney(order.amountPaise)}
        </Button>
      </div>
    </Dialog>
  );
}
