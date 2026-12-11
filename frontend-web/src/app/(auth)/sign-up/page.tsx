import type { Metadata } from 'next';
import { SignUpForm } from '@/components/auth/SignUpForm';
import { AuthCard } from '@/components/ui/AuthCard';

export const metadata: Metadata = { title: 'Create your patient account · CareLoop' };

export default function SignUpPage() {
  return (
    <AuthCard title="Create your patient account">
      <SignUpForm />
    </AuthCard>
  );
}
