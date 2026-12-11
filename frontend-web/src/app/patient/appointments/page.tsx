import type { Metadata } from 'next';
import { AppointmentList } from '@/components/appointments/AppointmentList';

export const metadata: Metadata = { title: 'Appointments · CareLoop' };

export default function Page() {
  return <AppointmentList viewer="patient" />;
}
