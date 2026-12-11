import type { Metadata } from 'next';
import { UserDetail } from '@/components/admin/UserDetail';

export const metadata: Metadata = { title: 'User · CareLoop' };

export default function Page() {
  return <UserDetail />;
}
