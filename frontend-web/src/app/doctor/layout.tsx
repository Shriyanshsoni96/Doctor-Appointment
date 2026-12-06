import { AppShell } from '@/components/layout/AppShell';

/** Doctor area: DOCTOR role only (UI guard; the API enforces roles). */
export default function DoctorLayout({ children }: LayoutProps<'/doctor'>) {
  return <AppShell roles={['DOCTOR']}>{children}</AppShell>;
}
