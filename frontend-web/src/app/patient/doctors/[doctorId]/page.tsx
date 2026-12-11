import type { Metadata } from 'next';
import { BookDoctor } from '@/components/patient/BookDoctor';

export const metadata: Metadata = { title: 'Book a visit · CareLoop' };

export default function Page() {
  return <BookDoctor />;
}
