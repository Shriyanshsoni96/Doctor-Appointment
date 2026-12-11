import type { Metadata } from 'next';
import { SchedulePage } from '@/components/doctor/SchedulePage';

export const metadata: Metadata = { title: 'Schedule · CareLoop' };

export default function Page() {
  return <SchedulePage />;
}
