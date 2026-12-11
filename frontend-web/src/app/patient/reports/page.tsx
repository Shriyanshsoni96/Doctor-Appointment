import type { Metadata } from 'next';
import { ReportsPage } from '@/components/patient/ReportsPage';

export const metadata: Metadata = { title: 'Medical reports · CareLoop' };

export default function Page() {
  return <ReportsPage />;
}
