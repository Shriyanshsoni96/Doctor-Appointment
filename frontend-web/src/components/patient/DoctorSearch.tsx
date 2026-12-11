'use client';

import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import type { DoctorCard } from '@careloop/shared';
import { PageHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { SelectField } from '@/components/ui/Inputs';
import { ListView } from '@/components/ui/ListView';
import { useList } from '@/lib/api/hooks';
import { CITIES, SPECIALTIES } from '@/lib/catalog';
import { formatMoney } from '@/lib/format';

const FEE_LIMITS = [60_000, 80_000, 100_000];

export function DoctorSearch() {
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [city, setCity] = useState('');
  const [maxFee, setMaxFee] = useState('');
  const q = useDeferredValue(name.trim());
  const doctors = useList<DoctorCard>('/doctors', {
    // The API needs two letters for a name search, and a specialty for a city (API_SPEC §4.2).
    q: q.length >= 2 ? q : undefined,
    specialty: specialty || undefined,
    city: (specialty && city) || undefined,
    maxFeePaise: maxFee || undefined,
    limit: 12,
  });

  return (
    <>
      <PageHeader title="Find a doctor" description="Pick a doctor to see free times." />
      <search className="grid gap-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-900">
        <Field
          label="Name"
          type="search"
          placeholder="Asha"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <SelectField
          label="Specialty"
          value={specialty}
          onChange={(e) => {
            setSpecialty(e.target.value);
            setCity('');
          }}
        >
          <option value="">All specialties</option>
          {SPECIALTIES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </SelectField>
        <SelectField
          label="City"
          value={city}
          disabled={!specialty}
          onChange={(e) => setCity(e.target.value)}
        >
          <option value="">{specialty ? 'All cities' : 'Choose a specialty first'}</option>
          {CITIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </SelectField>
        <SelectField label="Fee" value={maxFee} onChange={(e) => setMaxFee(e.target.value)}>
          <option value="">Any fee</option>
          {FEE_LIMITS.map((paise) => (
            <option key={paise} value={paise}>
              Up to {formatMoney(paise)}
            </option>
          ))}
        </SelectField>
      </search>
      <ListView list={doctors} empty="No doctors match. Try fewer filters.">
        {(items) => (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((d) => (
              <li key={d.id}>
                <Link
                  href={`/patient/doctors/${d.id}`}
                  className="flex h-full flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm hover:border-teal-600 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-teal-500"
                >
                  <span className="text-lg font-semibold">{d.name}</span>
                  <span className="text-teal-800 dark:text-teal-300">{d.specialty}</span>
                  <span className="text-sm text-zinc-600 dark:text-zinc-400">
                    {d.qualifications.join(', ')}
                  </span>
                  <span className="mt-auto flex justify-between pt-2 text-sm">
                    <span>
                      {d.city}, {d.experienceYears} years
                    </span>
                    <span className="font-semibold">{formatMoney(d.feePaise)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </ListView>
    </>
  );
}
