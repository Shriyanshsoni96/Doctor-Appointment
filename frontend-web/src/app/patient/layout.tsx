import { AppShell } from '@/components/layout/AppShell';

/** Patient area: PATIENT role only (UI guard; the API enforces roles). */
export default function PatientLayout({ children }: LayoutProps<'/patient'>) {
  return <AppShell roles={['PATIENT']}>{children}</AppShell>;
}
