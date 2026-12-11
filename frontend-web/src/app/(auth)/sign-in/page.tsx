import type { Metadata } from 'next';
import { SignInForm } from '@/components/auth/SignInForm';
import { AuthCard } from '@/components/ui/AuthCard';

export const metadata: Metadata = { title: 'Sign in · CareLoop' };

export default function SignInPage() {
  return (
    <AuthCard title="Sign in">
      <SignInForm />
    </AuthCard>
  );
}
