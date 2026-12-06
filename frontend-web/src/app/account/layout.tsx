import { AppShell } from '@/components/layout/AppShell';

/** Own account: every signed-in role. */
export default function AccountLayout({ children }: LayoutProps<'/account'>) {
  return <AppShell roles={['PATIENT', 'DOCTOR', 'ADMIN']}>{children}</AppShell>;
}
