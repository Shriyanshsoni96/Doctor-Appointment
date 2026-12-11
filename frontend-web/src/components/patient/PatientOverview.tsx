'use client';

import Link from 'next/link';
import type { Account, Appointment, Prescription } from '@careloop/shared';
import { AppointmentRow } from '@/components/appointments/AppointmentList';
import { PrescriptionCard } from '@/components/appointments/PrescriptionCard';
import { Card, PageHeader } from '@/components/ui/Card';
import { ListView } from '@/components/ui/ListView';
import { useList, useResource } from '@/lib/api/hooks';

const SHORTCUTS = [
  { href: '/patient/doctors', title: 'Find a doctor', text: 'Search by specialty, city and fee' },
  { href: '/patient/reports', title: 'Add a report', text: 'PDF, JPG or PNG, up to 5 MB' },
  { href: '/patient/payments', title: 'Payments', text: 'What you paid and what was refunded' },
];

export function PatientOverview() {
  const me = useResource<{ account: Account }>('/me');
  const upcoming = useList<Appointment>('/appointments', { scope: 'upcoming', limit: 3 });
  const prescriptions = useList<Prescription>('/prescriptions', { limit: 1 });
  const firstName = me.data?.account.name.split(' ')[0];
  return (
    <>
      <PageHeader title={firstName ? `Hello, ${firstName}` : 'Hello'} />
      <ul className="grid gap-4 sm:grid-cols-3">
        {SHORTCUTS.map((s) => (
          <li key={s.href}>
            <Link
              href={s.href}
              className="flex h-full flex-col gap-1 rounded-xl bg-teal-700 p-5 text-white shadow-sm hover:bg-teal-800"
            >
              <span className="font-semibold">{s.title}</span>
              <span className="text-sm text-teal-50">{s.text}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card title="Next appointments">
          <ListView
            list={{ ...upcoming, hasNextPage: false }}
            empty="Nothing booked. Find a doctor to get started."
          >
            {(items) =>
              items.map((a) => <AppointmentRow key={a.id} appointment={a} viewer="patient" />)
            }
          </ListView>
        </Card>
        <Card title="Latest prescription">
          <ListView list={{ ...prescriptions, hasNextPage: false }} empty="No prescriptions yet.">
            {(items) => items.map((rx) => <PrescriptionCard key={rx.id} prescription={rx} />)}
          </ListView>
        </Card>
      </div>
    </>
  );
}
