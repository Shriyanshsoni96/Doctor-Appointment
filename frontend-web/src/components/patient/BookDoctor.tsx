'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { todayInIndia, type Appointment, type DoctorProfile, type Slot } from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { TextAreaField } from '@/components/ui/Inputs';
import { Loaded } from '@/components/ui/ListView';
import { errorText, idempotencyKey, useAction, useResource } from '@/lib/api/hooks';
import { formatDate, formatDateTime, formatMoney, formatTime } from '@/lib/format';

const DAYS_SHOWN = 14;

function groupByDay(slots: Slot[]): [date: string, slots: Slot[]][] {
  const days = new Map<string, Slot[]>();
  for (const slot of slots) {
    const date = todayInIndia(new Date(slot.startAt));
    days.set(date, [...(days.get(date) ?? []), slot]);
  }
  return [...days];
}

export function BookDoctor() {
  const { doctorId } = useParams<{ doctorId: string }>();
  const doctor = useResource<DoctorProfile>(`/doctors/${doctorId}`);
  return (
    <>
      <Link
        href="/patient/doctors"
        className="text-sm text-teal-700 hover:underline dark:text-teal-400"
      >
        All doctors
      </Link>
      <Loaded state={doctor}>
        {doctor.data ? (
          <>
            <PageHeader
              title={doctor.data.name}
              description={`${doctor.data.specialty}, ${doctor.data.city}`}
            />
            <div className="grid items-start gap-6 lg:grid-cols-[1fr_2fr]">
              <Card title="About">
                {doctor.data.bio ? <p>{doctor.data.bio}</p> : null}
                <dl className="grid grid-cols-[7rem_1fr] gap-y-2 text-sm [&_dt]:text-zinc-600 dark:[&_dt]:text-zinc-400">
                  <dt>Qualifications</dt>
                  <dd>{doctor.data.qualifications.join(', ')}</dd>
                  <dt>Experience</dt>
                  <dd>{doctor.data.experienceYears} years</dd>
                  <dt>Visit length</dt>
                  <dd>{doctor.data.slotMinutes} minutes</dd>
                  <dt>Fee</dt>
                  <dd className="font-semibold">{formatMoney(doctor.data.feePaise)}</dd>
                </dl>
              </Card>
              <SlotPicker doctor={doctor.data} />
            </div>
          </>
        ) : null}
      </Loaded>
    </>
  );
}

function SlotPicker({ doctor }: { doctor: DoctorProfile }) {
  const router = useRouter();
  const [range] = useState(() => {
    const now = Date.now();
    return {
      from: todayInIndia(new Date(now)),
      to: todayInIndia(new Date(now + (DAYS_SHOWN - 1) * 24 * 60 * 60 * 1000)),
    };
  });
  const slots = useResource<Slot[]>(`/doctors/${doctor.id}/slots`, range);
  const [date, setDate] = useState<string | null>(null);
  const [startAt, setStartAt] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const book = useAction((api, slotStartAt: string) =>
    api.send<Appointment>('POST', '/appointments', {
      body: { doctorId: doctor.id, slotStartAt, reason: reason.trim() },
      idempotencyKey: idempotencyKey(),
    }),
  );

  const days = groupByDay(slots.data ?? []);
  const day = days.find(([d]) => d === date) ?? days[0];
  // Someone else may take the chosen slot while this page is open.
  const selected = day?.[1].find((s) => s.startAt === startAt);

  return (
    <Card title="Choose a time">
      <Loaded state={slots}>
        {day ? (
          <>
            <div role="group" aria-label="Day" className="flex gap-2 overflow-x-auto pb-2">
              {days.map(([d, free]) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={d === day[0]}
                  onClick={() => {
                    setDate(d);
                    setStartAt(null);
                  }}
                  className="shrink-0 rounded-lg border border-zinc-300 px-3 py-2 text-left text-sm hover:border-teal-600 aria-pressed:border-teal-700 aria-pressed:bg-teal-50 dark:border-zinc-700 dark:aria-pressed:bg-teal-950"
                >
                  <span className="block font-medium">{formatDate(d)}</span>
                  <span className="text-zinc-600 dark:text-zinc-400">{free.length} free</span>
                </button>
              ))}
            </div>
            <div
              role="group"
              aria-label="Time"
              className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5"
            >
              {day[1].map((slot) => (
                <button
                  key={slot.startAt}
                  type="button"
                  aria-pressed={slot === selected}
                  onClick={() => setStartAt(slot.startAt)}
                  className="rounded-md border border-zinc-300 px-2 py-2 text-sm hover:border-teal-600 aria-pressed:border-teal-700 aria-pressed:bg-teal-700 aria-pressed:text-white dark:border-zinc-700"
                >
                  {formatTime(slot.startAt)}
                </button>
              ))}
            </div>
            {selected ? (
              <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  book.mutate(selected.startAt, {
                    onSuccess: (a) => router.push(`/patient/appointments/${a.id}`),
                  });
                }}
              >
                <p>
                  {formatDateTime(selected.startAt)} for {formatMoney(doctor.feePaise)}
                </p>
                <TextAreaField
                  label="What is the visit about?"
                  required
                  minLength={3}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div>
                  <Button type="submit" busy={book.isPending} disabled={reason.trim().length < 3}>
                    Hold this time and pay
                  </Button>
                </div>
              </form>
            ) : null}
          </>
        ) : (
          <EmptyState>No free times in the next {DAYS_SHOWN} days.</EmptyState>
        )}
      </Loaded>
      {book.error ? <Alert>{errorText(book.error)}</Alert> : null}
    </Card>
  );
}
