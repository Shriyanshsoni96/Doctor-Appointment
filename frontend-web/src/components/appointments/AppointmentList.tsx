'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Appointment } from '@careloop/shared';
import { StatusBadge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/Card';
import { ListView } from '@/components/ui/ListView';
import { Choice } from '@/components/ui/Tabs';
import { useList } from '@/lib/api/hooks';
import { formatDate, formatTime } from '@/lib/format';

type Viewer = 'patient' | 'doctor';

/** One appointment as a link to its page, named after the other person. */
export function AppointmentRow({
  appointment: a,
  viewer,
}: {
  appointment: Appointment;
  viewer: Viewer;
}) {
  return (
    <Link
      href={`/${viewer}/appointments/${a.id}`}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm hover:border-teal-600 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-teal-500"
    >
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">{viewer === 'patient' ? a.doctorName : a.patientName}</span>
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          {viewer === 'patient' ? a.specialty : a.reason}
        </span>
      </span>
      <span className="flex items-center gap-4">
        <span className="text-right text-sm">
          <span className="block">{formatDate(a.startAt)}</span>
          <span className="block text-zinc-600 dark:text-zinc-400">{formatTime(a.startAt)}</span>
        </span>
        <StatusBadge status={a.status} />
      </span>
    </Link>
  );
}

const SCOPES = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
] as const;

export function AppointmentList({ viewer }: { viewer: Viewer }) {
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const list = useList<Appointment>('/appointments', { scope });
  return (
    <>
      <PageHeader
        title="Appointments"
        action={
          <Choice label="Show appointments" options={SCOPES} value={scope} onChange={setScope} />
        }
      />
      <ListView
        list={list}
        empty={
          scope === 'past' ? (
            'No past appointments yet.'
          ) : viewer === 'patient' ? (
            <>
              Nothing booked.{' '}
              <Link href="/patient/doctors" className="text-teal-700 underline dark:text-teal-400">
                Find a doctor
              </Link>
            </>
          ) : (
            'No upcoming appointments.'
          )
        }
      >
        {(items) => (
          <ul className="flex flex-col gap-3">
            {items.map((a) => (
              <li key={a.id}>
                <AppointmentRow appointment={a} viewer={viewer} />
              </li>
            ))}
          </ul>
        )}
      </ListView>
    </>
  );
}
