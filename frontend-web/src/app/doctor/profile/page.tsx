import type { Metadata } from 'next';
import { ProfileForm } from '@/components/doctor/ProfileForm';

export const metadata: Metadata = { title: 'Public profile · CareLoop' };

export default function Page() {
  return <ProfileForm />;
}
