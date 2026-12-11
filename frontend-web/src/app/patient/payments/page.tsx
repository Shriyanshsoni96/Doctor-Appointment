import type { Metadata } from 'next';
import { PaymentHistory } from '@/components/patient/PaymentHistory';

export const metadata: Metadata = { title: 'Payments · CareLoop' };

export default function Page() {
  return <PaymentHistory />;
}
