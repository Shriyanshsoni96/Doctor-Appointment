import type { Metadata } from 'next';
import { DoctorOverview } from '@/components/doctor/DoctorOverview';

export const metadata: Metadata = { title: 'Overview · CareLoop' };

export default function Page() {
  return <DoctorOverview />;
}
