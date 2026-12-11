import type { Metadata } from 'next';
import { AdminPayments } from '@/components/admin/AdminTables';

export const metadata: Metadata = { title: 'Payments · CareLoop' };

export default function Page() {
  return <AdminPayments />;
}
