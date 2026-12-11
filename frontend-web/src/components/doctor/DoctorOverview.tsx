'use client';

import { todayInIndia, type Account, type Appointment } from '@careloop/shared';
import { AppointmentRow } from '@/components/appointments/AppointmentList';
import { Card, PageHeader, StatTile } from '@/components/ui/Card';
import { ListView } from '@/components/ui/ListView';
import { useList, useResource } from '@/lib/api/hooks';

export function DoctorOverview() {
  const me = useResource<{ account: Account }>('/me');
  const requests = useList<Appointment>('/appointments', { status: 'REQUESTED', limit: 50 });
  const confirmed = useList<Appointment>('/appointments', { status: 'CONFIRMED', limit: 50 });
  const today = todayInIndia();
  const openToday = confirmed.items.filter((a) => todayInIndia(new Date(a.startAt)) === today);
  return (
    <>
      <PageHeader title={me.data ? `Hello, ${me.data.account.name}` : 'Hello'} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile label="Requests to answer" value={requests.items.length} />
        <StatTile label="Open visits today" value={openToday.length} />
        <StatTile label="Confirmed visits" value={confirmed.items.length} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card title="Requests to answer">
          <ListView list={requests} empty="No requests are waiting.">
            {(items) =>
              items.map((a) => <AppointmentRow key={a.id} appointment={a} viewer="doctor" />)
            }
          </ListView>
        </Card>
        <Card title="Confirmed visits">
          <ListView list={confirmed} empty="No confirmed visits.">
            {(items) =>
              items.map((a) => <AppointmentRow key={a.id} appointment={a} viewer="doctor" />)
            }
          </ListView>
        </Card>
      </div>
    </>
  );
}
