import type { Metadata } from 'next';
import { DashboardPlaceholder } from '@/components/layout/DashboardPlaceholder';

export const metadata: Metadata = { title: 'Patient dashboard · MEDICARE' };

export default function PatientHome() {
  return (
    <DashboardPlaceholder
      title="Patient dashboard"
      upcoming={[
        'Find doctors by specialty and city (Phase 2)',
        'Book and pay for appointments (Phases 3–4)',
        'Upload and share medical reports (Phase 5)',
        'View prescriptions (Phase 6)',
      ]}
    />
  );
}
