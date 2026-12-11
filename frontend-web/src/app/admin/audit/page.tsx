import type { Metadata } from 'next';
import { AuditLogTable } from '@/components/admin/AdminTables';

export const metadata: Metadata = { title: 'Audit log · CareLoop' };

export default function Page() {
  return <AuditLogTable />;
}
