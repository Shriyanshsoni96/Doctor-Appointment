'use client';

import type { Appointment, CancellationQuote, RefundRule } from '@careloop/shared';
import { Loaded } from '@/components/ui/ListView';
import { errorText, idempotencyKey, useAction, useResource } from '@/lib/api/hooks';
import { formatMoney } from '@/lib/format';
import { ReasonDialog } from './ReasonDialog';

const RULE_TEXT: Record<RefundRule, string> = {
  UNPAID: 'Nothing has been paid for this appointment.',
  NOT_ACCEPTED: 'The doctor has not accepted yet, so the refund is 100 %.',
  PATIENT_24H_PLUS: 'It is at least 24 hours before the start, so the refund is 100 %.',
  PATIENT_UNDER_24H: 'It is less than 24 hours before the start, so the refund is 50 %.',
  PATIENT_AFTER_START: 'The appointment has already started, so there is no refund.',
  DOCTOR: 'The doctor is cancelling, so the patient gets a 100 % refund.',
  ADMIN: 'CareLoop is cancelling, so the patient gets a 100 % refund.',
};

/** Shows the refund the server worked out before anyone confirms (PAT-5). */
export function CancelDialog({
  appointment,
  onClose,
}: {
  appointment: Appointment;
  onClose: () => void;
}) {
  const quote = useResource<CancellationQuote>(
    `/appointments/${appointment.id}/cancellation-quote`,
  );
  const cancel = useAction((api, reason: string) =>
    api.send('POST', `/appointments/${appointment.id}/cancel`, {
      body: { expectedVersion: appointment.version, reason },
      idempotencyKey: idempotencyKey(),
    }),
  );
  return (
    <ReasonDialog
      title="Cancel this appointment?"
      confirmLabel="Cancel appointment"
      busy={cancel.isPending}
      error={cancel.error ? errorText(cancel.error) : null}
      onConfirm={(reason) => cancel.mutate(reason, { onSuccess: onClose })}
      onClose={onClose}
    >
      <Loaded state={quote}>
        {quote.data ? (
          <div className="rounded-lg bg-zinc-100 p-4 dark:bg-zinc-800">
            <p className="text-lg font-semibold">Refund: {formatMoney(quote.data.refundPaise)}</p>
            <p className="text-sm">{RULE_TEXT[quote.data.rule]}</p>
          </div>
        ) : null}
      </Loaded>
    </ReasonDialog>
  );
}
