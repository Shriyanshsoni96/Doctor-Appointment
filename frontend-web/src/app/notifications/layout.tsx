import { AppShell } from '@/components/layout/AppShell';

/** Notifications: every signed-in role. */
export default function NotificationsLayout({ children }: LayoutProps<'/notifications'>) {
  return <AppShell roles={['PATIENT', 'DOCTOR', 'ADMIN']}>{children}</AppShell>;
}
