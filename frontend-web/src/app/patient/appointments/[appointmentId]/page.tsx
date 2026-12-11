import type { Metadata } from 'next';
import { AppointmentDetail } from '@/components/appointments/AppointmentDetail';

export const metadata: Metadata = { title: 'Appointment · CareLoop' };

export default function Page() {
  return <AppointmentDetail viewer="patient" />;
}
