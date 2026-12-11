'use client';

import { useState } from 'react';
import type { Appointment, Report, ReportSummary } from '@careloop/shared';
import { DownloadReport } from '@/components/patient/DownloadReport';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField } from '@/components/ui/Inputs';
import { errorText, idempotencyKey, useAction, useList } from '@/lib/api/hooks';
import { formatBytes, formatDate } from '@/lib/format';

/** Reports this appointment's doctor can open. Patients also share and unshare here. */
export function SharedReports({
  appointment,
  isPatient,
}: {
  appointment: Appointment;
  isPatient: boolean;
}) {
  const shared = appointment.sharedReports ?? [];
  const unshare = useAction((api, reportId: string) =>
    api.send('DELETE', `/appointments/${appointment.id}/reports/${reportId}`),
  );
  return (
    <Card title="Shared reports">
      {unshare.error ? <Alert>{errorText(unshare.error)}</Alert> : null}
      {shared.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {isPatient
            ? 'You have not shared any reports for this appointment.'
            : 'The patient has not shared any reports.'}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {shared.map((report) => (
            <li key={report.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span>
                <span className="block font-medium">{report.title}</span>
                <span className="text-sm text-zinc-600 dark:text-zinc-400">
                  {report.reportDate ? `${formatDate(report.reportDate)}, ` : ''}
                  {formatBytes(report.sizeBytes)}
                </span>
              </span>
              <span className="flex gap-4">
                <DownloadReport id={report.id} title={report.title} />
                {isPatient ? (
                  <Button
                    variant="link"
                    busy={unshare.isPending}
                    onClick={() => unshare.mutate(report.id)}
                  >
                    Stop sharing
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {appointment.allowedActions.includes('share-report') ? (
        <ShareForm appointmentId={appointment.id} shared={shared} />
      ) : null}
    </Card>
  );
}

function ShareForm({ appointmentId, shared }: { appointmentId: string; shared: ReportSummary[] }) {
  const reports = useList<Report>('/reports', { limit: 50 });
  const [selected, setSelected] = useState('');
  const share = useAction((api, reportId: string) =>
    api.send('POST', `/appointments/${appointmentId}/reports`, {
      body: { reportId },
      idempotencyKey: idempotencyKey(),
    }),
  );
  const available = reports.items.filter(
    (r) => r.status === 'AVAILABLE' && !shared.some((s) => s.id === r.id),
  );
  if (available.length === 0) return null;
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        share.mutate(selected, { onSuccess: () => setSelected('') });
      }}
    >
      <SelectField
        label="Share a report"
        value={selected}
        onChange={(event) => setSelected(event.target.value)}
      >
        <option value="">Choose a report</option>
        {available.map((r) => (
          <option key={r.id} value={r.id}>
            {r.title}
          </option>
        ))}
      </SelectField>
      <Button type="submit" variant="secondary" busy={share.isPending} disabled={!selected}>
        Share with doctor
      </Button>
      {share.error ? <Alert>{errorText(share.error)}</Alert> : null}
    </form>
  );
}
