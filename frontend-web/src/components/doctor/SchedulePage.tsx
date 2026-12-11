'use client';

import { useState } from 'react';
import {
  WEEKDAYS,
  todayInIndia,
  type Slot,
  type SlotStatus,
  type Weekday,
  type WeeklySchedule,
} from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Loaded } from '@/components/ui/ListView';
import { errorText, idempotencyKey, useAction, useResource } from '@/lib/api/hooks';
import { useAuth } from '@/lib/auth/AuthProvider';
import { formatTime } from '@/lib/format';

const DAY_NAME: Record<Weekday, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
  SUN: 'Sunday',
};
const TIME_INPUT =
  'rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900';

export function SchedulePage() {
  const schedule = useResource<WeeklySchedule>('/doctors/me/schedule');
  return (
    <>
      <PageHeader
        title="Schedule"
        description="Set your weekly hours, open slots from them, then block any you cannot take."
      />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card title="Weekly hours">
          <Loaded state={schedule}>
            {schedule.data ? <WeeklyHours schedule={schedule.data} /> : null}
          </Loaded>
        </Card>
        <div className="flex flex-col gap-6">
          <GenerateSlots />
          <DaySlots />
        </div>
      </div>
    </>
  );
}

interface Hours {
  key: string;
  weekday: Weekday;
  start: string;
  end: string;
}

const toHours = (schedule: WeeklySchedule): Hours[] =>
  schedule.days.flatMap(({ weekday, windows }) =>
    windows.map((w) => ({ ...w, weekday, key: crypto.randomUUID() })),
  );

function WeeklyHours({ schedule }: { schedule: WeeklySchedule }) {
  const [version, setVersion] = useState(schedule.version);
  const [hours, setHours] = useState(() => toHours(schedule));
  const save = useAction((api) =>
    api.send<WeeklySchedule>('PUT', '/doctors/me/schedule', {
      body: {
        days: WEEKDAYS.map((weekday) => ({
          weekday,
          windows: hours
            .filter((h) => h.weekday === weekday)
            .map(({ start, end }) => ({ start, end })),
        })).filter((day) => day.windows.length > 0),
        expectedVersion: version,
      },
    }),
  );
  const update = (key: string, change: Partial<Hours>) =>
    setHours((all) => all.map((h) => (h.key === key ? { ...h, ...change } : h)));

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(undefined, { onSuccess: (saved) => setVersion(saved.version) });
      }}
    >
      <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
        {WEEKDAYS.map((weekday) => {
          const name = DAY_NAME[weekday];
          const windows = hours.filter((h) => h.weekday === weekday);
          return (
            <li key={weekday} className="grid grid-cols-[6rem_1fr_auto] items-start gap-3 py-3">
              <span className="font-medium">{name}</span>
              <div className="flex flex-col gap-2">
                {windows.length === 0 ? (
                  <span className="text-sm text-zinc-600 dark:text-zinc-400">Closed</span>
                ) : null}
                {windows.map((h) => (
                  <div key={h.key} className="flex flex-wrap items-center gap-2">
                    <input
                      type="time"
                      required
                      aria-label={`${name} from`}
                      className={TIME_INPUT}
                      value={h.start}
                      onChange={(e) => update(h.key, { start: e.target.value })}
                    />
                    <span className="text-sm">to</span>
                    <input
                      type="time"
                      required
                      aria-label={`${name} to`}
                      className={TIME_INPUT}
                      value={h.end}
                      onChange={(e) => update(h.key, { end: e.target.value })}
                    />
                    <Button
                      variant="link"
                      aria-label={`Remove ${name} ${h.start} to ${h.end}`}
                      onClick={() => setHours((all) => all.filter((x) => x.key !== h.key))}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
              <Button
                variant="link"
                aria-label={`Add hours on ${name}`}
                onClick={() =>
                  setHours((all) => [
                    ...all,
                    { key: crypto.randomUUID(), weekday, start: '09:00', end: '13:00' },
                  ])
                }
              >
                Add hours
              </Button>
            </li>
          );
        })}
      </ul>
      {save.error ? <Alert>{errorText(save.error)}</Alert> : null}
      {save.isSuccess ? (
        <Alert tone="success">Weekly hours saved. Open slots to offer them to patients.</Alert>
      ) : null}
      <div>
        <Button type="submit" busy={save.isPending}>
          Save weekly hours
        </Button>
      </div>
    </form>
  );
}

function GenerateSlots() {
  const [from, setFrom] = useState(() => todayInIndia());
  const [to, setTo] = useState(() => todayInIndia(new Date(Date.now() + 29 * 86_400_000)));
  const generate = useAction((api) =>
    api.send<{ created: number; skippedExisting: number }>('POST', '/doctors/me/slots/generate', {
      body: { from, to },
      idempotencyKey: idempotencyKey(),
    }),
  );
  return (
    <Card title="Open slots">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          generate.mutate();
        }}
      >
        <Field
          label="From"
          type="date"
          required
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <Field
          label="To"
          type="date"
          required
          min={from}
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        <Button type="submit" busy={generate.isPending}>
          Open slots
        </Button>
      </form>
      {generate.error ? <Alert>{errorText(generate.error)}</Alert> : null}
      {generate.data ? (
        <Alert tone="success">
          {generate.data.created} new slots opened. {generate.data.skippedExisting} already existed.
        </Alert>
      ) : null}
    </Card>
  );
}

const SLOT_TEXT: Record<SlotStatus, string> = {
  AVAILABLE: 'Free',
  HELD: 'Being paid',
  BOOKED: 'Booked',
  BLOCKED: 'Blocked',
};

function DaySlots() {
  const doctorId = useAuth().session?.userId ?? '';
  const [date, setDate] = useState(() => todayInIndia());
  const slots = useResource<Slot[]>(`/doctors/${doctorId}/slots`, { from: date, to: date });
  const toggle = useAction((api, slot: Slot) =>
    api.send(
      'POST',
      `/doctors/me/slots/${encodeURIComponent(slot.startAt)}/${
        slot.status === 'BLOCKED' ? 'unblock' : 'block'
      }`,
    ),
  );
  return (
    <Card title="Slots on a day">
      <div className="max-w-48">
        <Field
          label="Day"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value || date)}
        />
      </div>
      {toggle.error ? <Alert>{errorText(toggle.error)}</Alert> : null}
      <Loaded state={slots}>
        {slots.data && slots.data.length > 0 ? (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {slots.data.map((slot) => {
              const verb = slot.status === 'BLOCKED' ? 'Unblock' : 'Block';
              const canToggle = slot.status === 'AVAILABLE' || slot.status === 'BLOCKED';
              return (
                <li
                  key={slot.startAt}
                  className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm ${
                    slot.status === 'AVAILABLE'
                      ? 'border-zinc-300 dark:border-zinc-700'
                      : 'border-transparent bg-zinc-100 dark:bg-zinc-800'
                  }`}
                >
                  <span>
                    <span className="block font-medium">{formatTime(slot.startAt)}</span>
                    <span className="text-zinc-600 dark:text-zinc-400">
                      {SLOT_TEXT[slot.status]}
                    </span>
                  </span>
                  {canToggle ? (
                    <Button
                      variant="link"
                      disabled={toggle.isPending}
                      aria-label={`${verb} ${formatTime(slot.startAt)}`}
                      onClick={() => toggle.mutate(slot)}
                    >
                      {verb}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState>No slots on this day.</EmptyState>
        )}
      </Loaded>
    </Card>
  );
}
