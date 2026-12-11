import type { Metadata } from 'next';
import { PrescriptionList } from '@/components/appointments/PrescriptionList';

export const metadata: Metadata = { title: 'Prescriptions · CareLoop' };

export default function Page() {
  return <PrescriptionList viewer="patient" />;
}
