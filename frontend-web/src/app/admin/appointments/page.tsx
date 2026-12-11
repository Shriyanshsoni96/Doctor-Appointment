import type { Metadata } from 'next';
import { AdminAppointments } from '@/components/admin/AdminTables';

export const metadata: Metadata = { title: 'Appointments · CareLoop' };

export default function Page() {
  return <AdminAppointments />;
}
