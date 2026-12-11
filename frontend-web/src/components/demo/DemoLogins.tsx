'use client';

import { Button } from '@/components/ui/Button';
import { DEMO_CODE, DEMO_LOGINS, DEMO_MODE, DEMO_PASSWORD } from '@/demo/accounts';

/** The fixed demo logins, shown on the sign-in page in demo mode. */
export function DemoLogins({ onSelect }: { onSelect: (email: string, password: string) => void }) {
  return (
    <section
      aria-label="Demo logins"
      className="flex flex-col gap-3 rounded-lg bg-teal-50 p-4 text-sm dark:bg-teal-950"
    >
      <p>
        Try CareLoop as a patient, a doctor or the admin. Password for all:{' '}
        <code className="font-mono font-semibold">{DEMO_PASSWORD}</code>
      </p>
      <div className="grid grid-cols-3 gap-2">
        {DEMO_LOGINS.map((login) => (
          <Button
            key={login.role}
            variant="secondary"
            aria-label={`${login.label} demo`}
            title={login.email}
            onClick={() => onSelect(login.email, DEMO_PASSWORD)}
          >
            {login.label}
          </Button>
        ))}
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
