import type { Metadata } from 'next';
import { AccountForm } from '@/components/account/AccountForm';

export const metadata: Metadata = { title: 'Your account · CareLoop' };

export default function AccountPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Your account</h1>
      <AccountForm />
    </>
  );
}
