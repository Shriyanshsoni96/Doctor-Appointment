'use client';

import { useState } from 'react';
import {
  todayInIndia,
  type AnalyticsDay,
  type AnalyticsSummary,
  type AppointmentStatus,
} from '@careloop/shared';
import { Card, PageHeader, StatTile } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Loaded } from '@/components/ui/ListView';
import { useResource } from '@/lib/api/hooks';
import { STATUS_LABEL, formatMoney } from '@/lib/format';
import { CategoryBars, DailyColumns } from './BarCharts';

const shortDay = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export function AdminOverview() {
  const [from, setFrom] = useState(() => todayInIndia(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(() => todayInIndia());
  const summary = useResource<AnalyticsSummary>('/admin/analytics/summary', { from, to });
  const days = useResource<AnalyticsDay[]>('/admin/analytics/timeseries', { from, to });
  const perDay = (value: (d: AnalyticsDay) => number) =>
    (days.data ?? []).map((d) => ({ label: shortDay.format(new Date(d.date)), value: value(d) }));

  return (
    <>
      <PageHeader
        title="Overview"
        action={
          <div className="flex gap-3">
            <Field
              label="From"
              type="date"
              max={to}
              value={from}
              onChange={(e) => setFrom(e.target.value || from)}
            />
            <Field
              label="To"
              type="date"
              min={from}
              value={to}
              onChange={(e) => setTo(e.target.value || to)}
            />
          </div>
        }
      />
      <Loaded state={summary}>
        {summary.data ? (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <StatTile label="Appointments" value={summary.data.appointments.total} />
              <StatTile label="Payments taken" value={formatMoney(summary.data.revenuePaise)} />
              <StatTile label="Refunds" value={formatMoney(summary.data.refundsPaise)} />
              <StatTile label="New patients" value={summary.data.newPatients} />
              <StatTile label="Active doctors" value={summary.data.activeDoctors} />
            </div>
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <Card>
                <DailyColumns title="Appointments per day" points={perDay((d) => d.bookings)} />
              </Card>
              <Card>
                <DailyColumns
                  title="Payments taken per day"
                  points={perDay((d) => d.revenuePaise)}
                  format={formatMoney}
                />
              </Card>
              <Card>
                <CategoryBars
                  title="Appointments by status"
                  points={Object.entries(summary.data.appointments.byStatus)
                    .map(([status, value]) => ({
                      label: STATUS_LABEL[status as AppointmentStatus],
                      value,
                    }))
                    .sort((a, b) => b.value - a.value)}
                />
              </Card>
              <Card>
                <CategoryBars
                  title="Top specialties"
                  points={summary.data.topSpecialties.map((s) => ({
                    label: s.specialty,
                    value: s.count,
                  }))}
                />
              </Card>
            </div>
          </>
        ) : null}
      </Loaded>
    </>
  );
}
