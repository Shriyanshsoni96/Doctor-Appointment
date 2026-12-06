import { AppShell } from '@/components/layout/AppShell';

/** Admin area: ADMIN role only, web-only (D3). UI guard; the API enforces roles. */
export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return <AppShell roles={['ADMIN']}>{children}</AppShell>;
}
