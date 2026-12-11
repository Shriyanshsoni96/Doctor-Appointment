'use client';

import { useState } from 'react';

/** Single-series bar charts in plain HTML: one brand hue, values in text ink. */

export interface Point {
  label: string;
  value: number;
}
type Format = (value: number) => string;

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 6, 8, 10].map((n) => n * step).find((n) => n >= value) ?? value;
}

function DataTable({ title, points, format }: { title: string; points: Point[]; format: Format }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">Show as table</summary>
      <div className="mt-2 max-h-60 overflow-y-auto">
        <table className="w-full text-left">
          <caption className="sr-only">{title}</caption>
          <tbody>
            {points.map((p) => (
              <tr key={p.label}>
                <th scope="row" className="py-0.5 font-normal">
                  {p.label}
                </th>
                <td className="py-0.5 text-right tabular-nums">{format(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** One value per day. Point at a day to read it; the table lists them all. */
export function DailyColumns({
  title,
  points,
  format = String,
}: {
  title: string;
  points: Point[];
  format?: Format;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const shown = active === null ? undefined : points[active];
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-zinc-600 tabular-nums dark:text-zinc-400">
          {shown ? `${shown.label}: ${format(shown.value)}` : 'Point at a day for its value'}
        </span>
      </figcaption>
      <div
        role="img"
        aria-label={`${title}, ${points.length} days. The table below lists every value.`}
        className="grid grid-cols-[auto_1fr] gap-x-2 text-xs text-zinc-600 dark:text-zinc-400"
      >
        <div className="flex h-40 flex-col justify-between text-right tabular-nums">
          {[max, max / 2, 0].map((tick) => (
            <span key={tick} className="leading-none">
              {format(tick)}
            </span>
          ))}
        </div>
        <div className="relative h-40">
          {[0, 50, 100].map((top) => (
            <div
              key={top}
              className="absolute inset-x-0 h-px bg-zinc-200 dark:bg-zinc-700"
              style={{ top: `${top}%` }}
            />
          ))}
          <div className="absolute inset-0 flex" onPointerLeave={() => setActive(null)}>
            {points.map((p, i) => (
              // The whole column is the hover target, not only the bar.
              <div
                key={p.label}
                onPointerEnter={() => setActive(i)}
                className="flex h-full flex-1 items-end justify-center px-px"
              >
                <div
                  className={`w-full max-w-6 rounded-t ${
                    active === null || active === i
                      ? 'bg-teal-700 dark:bg-teal-500'
                      : 'bg-teal-700/40 dark:bg-teal-500/40'
                  }`}
                  style={{ height: `${(p.value / max) * 100}%` }}
                />
              </div>
            ))}
          </div>
        </div>
        <span />
        <div className="flex justify-between pt-1">
          <span>{points[0]?.label}</span>
          <span>{points.at(-1)?.label}</span>
        </div>
      </div>
      <DataTable title={title} points={points} format={format} />
    </figure>
  );
}

/** Categories compared, with the value at the end of each bar. */
export function CategoryBars({ title, points }: { title: string; points: Point[] }) {
  const max = Math.max(1, ...points.map((p) => p.value));
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="font-semibold">{title}</figcaption>
      {points.length === 0 ? <p className="text-sm">No appointments in this period.</p> : null}
      <ul className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-sm">
        {points.map((p) => (
          <li key={p.label} className="contents">
            <span>{p.label}</span>
            <span className="flex items-center gap-2" title={`${p.label}: ${p.value}`}>
              <span
                aria-hidden
                className="h-4 rounded-r bg-teal-700 dark:bg-teal-500"
                style={{ width: `${(p.value / max) * 85}%` }}
              />
              <span className="tabular-nums">{p.value}</span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
