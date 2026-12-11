'use client';

import { Button } from '@/components/ui/Button';
import { DEMO_CODE, DEMO_LOGINS, DEMO_PASSWORD } from '@/demo/accounts';

/** The fixed demo logins, shown on the sign-in page in demo mode. */
export function DemoLogins({ onSelect }: { onSelect: (email: string, password: string) => void }) {
  return (
    <section
      aria-label="Demo logins"
      className="flex flex-col gap-3 rounded-lg bg-teal-50 p-4 text-sm dark:bg-teal-950"
    >
      <p>
        Try CareLoop with a demo login. Password for all:{' '}
        <code className="font-mono font-semibold">{DEMO_PASSWORD}</code>
      </p>
      <ul className="flex flex-col gap-2">
        {DEMO_LOGINS.map((login) => (
          <li key={login.role} className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block font-medium">{login.name}</span>
              <span className="block truncate text-zinc-600 dark:text-zinc-400">{login.email}</span>
            </span>
            <Button variant="secondary" onClick={() => onSelect(login.email, DEMO_PASSWORD)}>
              {login.label} demo
            </Button>
          </li>
        ))}
      </ul>
      <p className="text-zinc-600 dark:text-zinc-400">
        Any code that would be emailed is <code className="font-mono">{DEMO_CODE}</code>.
      </p>
    </section>
  );
}
