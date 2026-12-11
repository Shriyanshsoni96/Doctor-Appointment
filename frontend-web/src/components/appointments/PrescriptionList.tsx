'use client';

import Link from 'next/link';
import type { Prescription } from '@careloop/shared';
import { PageHeader } from '@/components/ui/Card';
import { ListView } from '@/components/ui/ListView';
import { useList } from '@/lib/api/hooks';
import { PrescriptionCard } from './PrescriptionCard';

/** Newest first, for the patient or the doctor who wrote them. */
export function PrescriptionList({ viewer }: { viewer: 'patient' | 'doctor' }) {
  const prescriptions = useList<Prescription>('/prescriptions');
  return (
    <>
      <PageHeader title="Prescriptions" />
      <ListView list={prescriptions} empty="No prescriptions yet.">
        {(items) => (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {items.map((rx) => (
              <PrescriptionCard
                key={rx.id}
                prescription={rx}
                action={
                  <Link
                    href={`/${viewer}/appointments/${rx.appointmentId}`}
                    className="text-sm text-teal-700 hover:underline dark:text-teal-400"
                  >
                    View appointment
                  </Link>
                }
              />
            ))}
          </div>
        )}
      </ListView>
    </>
  );
}
