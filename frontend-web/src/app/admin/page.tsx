import type { Metadata } from 'next';
import { DashboardPlaceholder } from '@/components/layout/DashboardPlaceholder';

export const metadata: Metadata = { title: 'Admin dashboard · CareLoop' };

export default function AdminHome() {
  return (
    <DashboardPlaceholder
      title="Admin dashboard"
      upcoming={[
        'Create and manage doctors (Phase 2)',
        'Appointments, payments and refunds (Phases 3–4)',
        'Analytics and audit logs (Phase 8)',
      ]}
    />
  );
}
