import type { Metadata } from 'next';
import { PatientOverview } from '@/components/patient/PatientOverview';

export const metadata: Metadata = { title: 'Overview · CareLoop' };

export default function Page() {
  return <PatientOverview />;
}
