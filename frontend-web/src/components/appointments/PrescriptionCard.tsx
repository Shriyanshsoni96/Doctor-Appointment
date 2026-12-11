import type { Prescription } from '@careloop/shared';
import { Badge } from '@/components/ui/Badge';
import { formatDate } from '@/lib/format';

/** A prescription as patients and doctors read it. */
export function PrescriptionCard({
  prescription: rx,
  action,
}: {
  prescription: Prescription;
  action?: React.ReactNode;
}) {
  return (
    <article
      aria-label={`Prescription: ${rx.diagnosis}`}
      className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{rx.diagnosis}</h3>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {rx.doctorName} for {rx.patientName}, {formatDate(rx.createdAt)}
          </p>
        </div>
        {rx.status === 'REVOKED' ? <Badge tone="bad">Revoked, do not use</Badge> : action}
      </div>
      <ul className="flex flex-col gap-2">
        {rx.medicines.map((m, i) => (
          <li key={i} className="rounded-lg bg-zinc-50 px-3 py-2 text-sm dark:bg-zinc-800">
            <p className="font-medium">
              {m.name} {m.dosage}
            </p>
            <p className="text-zinc-600 dark:text-zinc-300">
              {m.frequency} for {m.durationDays} {m.durationDays === 1 ? 'day' : 'days'}
              {m.instructions ? `. ${m.instructions}` : ''}
            </p>
          </li>
        ))}
      </ul>
      {rx.advice ? <p className="text-sm">Advice: {rx.advice}</p> : null}
      {rx.followUpDate ? <p className="text-sm">Follow-up: {formatDate(rx.followUpDate)}</p> : null}
    </article>
  );
}
