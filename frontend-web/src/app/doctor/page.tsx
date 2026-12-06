import type { Metadata } from 'next';
import { DashboardPlaceholder } from '@/components/layout/DashboardPlaceholder';

export const metadata: Metadata = { title: 'Doctor dashboard · MEDICARE' };

export default function DoctorHome() {
  return (
    <DashboardPlaceholder
      title="Doctor dashboard"
      upcoming={[
        'Public profile, weekly schedule and slots (Phase 2)',
        'Accept, reject and complete appointments (Phase 3)',
        'View shared reports (Phase 5)',
        'Write prescriptions (Phase 6)',
      ]}
    />
  );
}
