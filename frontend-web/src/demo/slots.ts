import {
  WEEKDAYS,
  todayInIndia,
  type Slot,
  type SlotMinutes,
  type WeeklySchedule,
} from '@careloop/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

/** IST calendar date + HH:mm → UTC milliseconds. */
export const istToUtc = (date: string, time: string) => Date.parse(`${date}T${time}:00+05:30`);

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export const istDateOf = (iso: string) => todayInIndia(new Date(iso));

/** Every slot the weekly schedule produces from `from` to `to` (IST dates, inclusive). */
export function slotsFromSchedule(
  schedule: WeeklySchedule,
  slotMinutes: SlotMinutes,
  from: string,
  to: string,
): Slot[] {
  const slots: Slot[] = [];
  const length = slotMinutes * 60_000;
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const weekday = WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7];
    const windows = schedule.days.find((d) => d.weekday === weekday)?.windows ?? [];
    for (const { start, end } of windows) {
      const last = istToUtc(date, end) - length;
      for (let at = istToUtc(date, start); at <= last; at += length) {
        slots.push({
          startAt: new Date(at).toISOString(),
          endAt: new Date(at + length).toISOString(),
          status: 'AVAILABLE',
        });
      }
    }
  }
  return slots;
}
