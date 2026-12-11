import type { Role } from '@careloop/shared';

/**
 * True when the app runs on the in-browser demo API instead of AWS. Opt-in per build
 * (NEXT_PUBLIC_DEMO_MODE=true); a deployment with real users must never set it.
 */
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

/**
 * Fixed demo logins. They are not secrets: they open only the sample data that the demo API
 * keeps in the visitor's own browser, and no Cognito user has them.
 */
export const DEMO_PASSWORD = 'CareLoop@123';

/** Every "emailed" code in demo mode (sign-up, sign-in code, password reset). */
export const DEMO_CODE = '123456';

export const DEMO_IDS = {
  patient: '10000000-0000-4000-8000-000000000001',
  doctor: '20000000-0000-4000-8000-000000000001',
  admin: '30000000-0000-4000-8000-000000000001',
} as const;

export const DEMO_LOGINS: readonly { role: Role; label: string; name: string; email: string }[] = [
  { role: 'PATIENT', label: 'Patient', name: 'Riya Shah', email: 'patient@careloop.demo' },
  { role: 'DOCTOR', label: 'Doctor', name: 'Dr. Asha Mehta', email: 'doctor@careloop.demo' },
  { role: 'ADMIN', label: 'Admin', name: 'Kabir Rao', email: 'admin@careloop.demo' },
];
