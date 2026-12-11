import type { Metadata } from 'next';
import { DoctorSearch } from '@/components/patient/DoctorSearch';

export const metadata: Metadata = { title: 'Find a doctor · CareLoop' };

export default function Page() {
  return <DoctorSearch />;
}
