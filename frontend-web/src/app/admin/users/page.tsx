import type { Metadata } from 'next';
import { UserList } from '@/components/admin/UserList';

export const metadata: Metadata = { title: 'Users · CareLoop' };

export default function Page() {
  return <UserList />;
}
