import type { Metadata } from 'next';
import { NotificationCentre } from '@/components/layout/NotificationCentre';

export const metadata: Metadata = { title: 'Notifications · CareLoop' };

export default function Page() {
  return <NotificationCentre />;
}
