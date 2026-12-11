'use client';

import { Button } from '@/components/ui/Button';
import { DEMO_CODE, DEMO_LOGINS, DEMO_MODE, DEMO_PASSWORD } from '@/demo/accounts';

const patient = DEMO_LOGINS.find((login) => login.role === 'PATIENT');

/**
 * The demo patient, shown on the sign-in page in demo mode. The doctor and admin logins still
 * work when typed, but are listed only in the README.
 */
export function DemoLogins({ onSelect }: { onSelect: (email: string, password: string) => void }) {
  if (!patient) return null;
  return (
    <section
      aria-label="Demo login"
      className="flex flex-col gap-3 rounded-lg bg-teal-50 p-4 text-sm dark:bg-teal-950"
    >
      <p>Try CareLoop as a sample patient:</p>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate">{patient.email}</span>
          <code className="font-mono font-semibold">{DEMO_PASSWORD}</code>
        </span>
        <Button variant="secondary" onClick={() => onSelect(patient.email, DEMO_PASSWORD)}>
          Patient demo
        </Button>
      </div>
      <DemoCodeHint />
    </section>
  );
}

/** No email is sent in demo mode, so the forms that ask for a code show it. */
export function DemoCodeHint() {
  if (!DEMO_MODE) return null;
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400">
      No email is sent in demo mode. Use the code <code className="font-mono">{DEMO_CODE}</code>.
    </p>
  );
}
