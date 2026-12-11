'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { Appointment, AppointmentAction, Prescription } from '@careloop/shared';
import { PrescriptionForm } from '@/components/doctor/PrescriptionForm';
import { Alert } from '@/components/ui/Alert';
import { PaymentBadge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/Card';
import { Loaded } from '@/components/ui/ListView';
import { errorText, idempotencyKey, useAction, useResource } from '@/lib/api/hooks';
import { STATUS_LABEL, formatDate, formatDateTime, formatMoney, formatTime } from '@/lib/format';
import { CancelDialog } from './CancelDialog';
import { PaymentPanel } from './PaymentPanel';
import { PrescriptionCard } from './PrescriptionCard';
import { ReasonDialog } from './ReasonDialog';
import { SharedReports } from './SharedReports';

type Viewer = 'patient' | 'doctor' | 'admin';
type OpenDialog = 'cancel' | 'reject' | { prescribe: Prescription | null } | null;

/**
 * One appointment, for all three roles. Which buttons appear comes only from the server's
 * `allowedActions`; this screen knows no transition or refund rules.
 */
export function AppointmentDetail({ viewer }: { viewer: Viewer }) {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const state = useResource<Appointment>(`/appointments/${appointmentId}`, {}, 30_000);
  return (
    <>
      <Link
        href={`/${viewer}/appointments`}
        className="text-sm text-teal-700 hover:underline dark:text-teal-400"
      >
        All appointments
      </Link>
      <Loaded state={state}>
        {state.data ? <Detail appointment={state.data} viewer={viewer} /> : null}
      </Loaded>
    </>
  );
}

const titleFor = (a: Appointment, viewer: Viewer) =>
  ({
    patient: a.doctorName,
    doctor: a.patientName,
    admin: `${a.patientName} with ${a.doctorName}`,
  })[viewer];

function Detail({ appointment: a, viewer }: { appointment: Appointment; viewer: Viewer }) {
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const can = (action: AppointmentAction) => a.allowedActions.includes(action);
  const close = () => setDialog(null);

  const act = useAction((api, input: { action: AppointmentAction; reason?: string }) =>
    api.send('POST', `/appointments/${a.id}/${input.action}`, {
      body: {
        expectedVersion: a.version,
        ...(input.reason === undefined ? {} : { reason: input.reason }),
      },
      idempotencyKey: idempotencyKey(),
    }),
  );
  const revoke = useAction((api, id: string) =>
    api.send('POST', `/appointments/${a.id}/prescriptions/${id}/revoke`),
  );
  const error = act.error ?? revoke.error;

  return (
    <>
      <PageHeader
        title={titleFor(a, viewer)}
        description={`${formatDate(a.startAt)}, ${formatTime(a.startAt)} to ${formatTime(a.endAt)}`}
        action={<StatusBadge status={a.status} />}
      />
      {error && dialog === null ? <Alert>{errorText(error)}</Alert> : null}

      {can('pay') ? <PaymentPanel appointment={a} /> : null}

      <div className="flex flex-wrap gap-3 empty:hidden">
        {can('accept') ? (
          <Button busy={act.isPending} onClick={() => act.mutate({ action: 'accept' })}>
            Accept
          </Button>
        ) : null}
        {can('reject') ? (
          <Button variant="secondary" onClick={() => setDialog('reject')}>
            Decline
          </Button>
        ) : null}
        {can('complete') ? (
          <Button busy={act.isPending} onClick={() => act.mutate({ action: 'complete' })}>
            Mark as completed
          </Button>
        ) : null}
        {can('no-show') ? (
          <Button
            variant="secondary"
            busy={act.isPending}
            onClick={() => act.mutate({ action: 'no-show' })}
          >
            Patient did not come
          </Button>
        ) : null}
        {can('prescribe') ? (
          <Button variant="secondary" onClick={() => setDialog({ prescribe: null })}>
            Write a prescription
          </Button>
        ) : null}
        {can('cancel') ? (
          <Button variant="secondary" onClick={() => setDialog('cancel')}>
            Cancel appointment
          </Button>
        ) : null}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-6">
          <Card title="Details">
            <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm [&_dt]:text-zinc-600 dark:[&_dt]:text-zinc-400">
              <dt>Specialty</dt>
              <dd>{a.specialty}</dd>
              <dt>Fee</dt>
              <dd>{formatMoney(a.feePaise)}</dd>
              {a.reason ? (
                <>
                  <dt>Reason for visit</dt>
                  <dd>{a.reason}</dd>
                </>
              ) : null}
              {a.cancellation ? (
                <>
                  <dt>{STATUS_LABEL[a.status]} because</dt>
                  <dd>{a.cancellation.reason}</dd>
                  <dt>Refund</dt>
                  <dd>
                    {formatMoney(a.cancellation.refundPaise)} ({a.cancellation.refundPercent} %)
                  </dd>
                </>
              ) : null}
            </dl>
          </Card>

          {viewer === 'admin' ? null : (
            <SharedReports appointment={a} isPatient={viewer === 'patient'} />
          )}

          {a.prescriptions && a.prescriptions.length > 0 ? (
            <section aria-label="Prescriptions" className="flex flex-col gap-3">
              <h2 className="font-semibold">Prescriptions</h2>
              {a.prescriptions.map((rx) => (
                <PrescriptionCard
                  key={rx.id}
                  prescription={rx}
                  action={
                    can('prescribe') ? (
                      <span className="flex gap-4">
                        <Button variant="link" onClick={() => setDialog({ prescribe: rx })}>
                          Edit
                        </Button>
                        <Button
                          variant="link"
                          busy={revoke.isPending}
                          onClick={() => revoke.mutate(rx.id)}
                        >
                          Revoke
                        </Button>
                      </span>
                    ) : undefined
                  }
                />
              ))}
            </section>
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          <Card title="Progress">
            <ol className="flex flex-col gap-3 border-l-2 border-zinc-200 pl-4 text-sm dark:border-zinc-700">
              {a.statusHistory.map((step, i) => (
                <li key={i}>
                  <p className="font-medium">{STATUS_LABEL[step.status]}</p>
                  <p className="text-zinc-600 dark:text-zinc-400">{formatDateTime(step.at)}</p>
                </li>
              ))}
            </ol>
          </Card>
          {a.payments && a.payments.length > 0 ? (
            <Card title="Payments">
              <ul className="flex flex-col gap-3 text-sm">
                {a.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2">
                    <span>
                      {formatMoney(p.amountPaise)}
                      {p.refundedPaise > 0 ? (
                        <span className="block text-zinc-600 dark:text-zinc-400">
                          {formatMoney(p.refundedPaise)} refunded
                        </span>
                      ) : null}
                    </span>
                    <PaymentBadge status={p.status} />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>

      {dialog === 'cancel' ? <CancelDialog appointment={a} onClose={close} /> : null}
      {dialog === 'reject' ? (
        <ReasonDialog
          title="Decline this request?"
          confirmLabel="Decline request"
          busy={act.isPending}
          error={act.error ? errorText(act.error) : null}
          onConfirm={(reason) => act.mutate({ action: 'reject', reason }, { onSuccess: close })}
          onClose={close}
        >
          <p className="text-sm">The patient sees your reason and is refunded in full.</p>
        </ReasonDialog>
      ) : null}
      {dialog !== null && typeof dialog === 'object' ? (
        <PrescriptionForm
          appointmentId={a.id}
          {...(dialog.prescribe ? { existing: dialog.prescribe } : {})}
          onClose={close}
        />
      ) : null}
    </>
  );
}
