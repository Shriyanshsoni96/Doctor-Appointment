'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { CompleteSignUp } from '@/components/auth/CompleteSignUp';
import { DemoLogins } from '@/components/demo/DemoLogins';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { DEMO_MODE } from '@/demo/accounts';
import type { SignInStep } from '@/lib/auth/auth-client';
import { useAuth } from '@/lib/auth/AuthProvider';
import { authErrorMessage } from '@/lib/auth/errors';
import { HOME_FOR_ROLE } from '@/lib/auth/roles';
import {
  codeFormSchema,
  emailOnlySchema,
  newPasswordSchema,
  passwordSignInSchema,
} from '@/lib/auth/schemas';

type Method = 'password' | 'code';
type Stage = 'start' | 'emailCode' | 'newPassword' | 'needsConfirmation' | 'needsReset';

/**
 * Sign-in with password (SRP) or passwordless email code (USER_AUTH + EMAIL_OTP), plus the
 * first-login "choose a password" step for admin-invited users.
 */
export function SignInForm() {
  const auth = useAuth();
  const router = useRouter();
  const [method, setMethod] = useState<Method>('password');
  const [stage, setStage] = useState<Stage>('start');
  const [error, setError] = useState<string | null>(null);

  // Already signed in (or just finished): go to the role's home.
  useEffect(() => {
    if (auth.status === 'signedIn' && auth.session.role) {
      router.replace(HOME_FOR_ROLE[auth.session.role]);
    }
  }, [auth.status, auth.session, router]);

  async function handleStep(run: () => Promise<SignInStep>) {
    setError(null);
    try {
      const step = await run();
      if (step === 'DONE') {
        const session = await auth.refresh();
        // Signed in without a role is handled below by CompleteSignUp.
        if (!session) setError(authErrorMessage(null));
        return;
      }
      setStage(
        (
          {
            CONFIRM_EMAIL_CODE: 'emailCode',
            NEW_PASSWORD_REQUIRED: 'newPassword',
            CONFIRM_SIGN_UP: 'needsConfirmation',
            RESET_PASSWORD: 'needsReset',
          } as const
        )[step],
      );
    } catch (e) {
      setError(authErrorMessage(e));
    }
  }

  if (auth.status === 'signedIn' && auth.session.role === null) return <CompleteSignUp />;

  return (
    <div className="flex flex-col gap-5">
      {error ? <Alert>{error}</Alert> : null}

      {stage === 'start' ? (
        <>
          {DEMO_MODE ? (
            <DemoLogins
              onSelect={(email, password) =>
                void handleStep(() => auth.client.signInWithPassword(email, password))
              }
            />
          ) : null}
          <div role="group" aria-label="Sign-in method" className="grid grid-cols-2 gap-2">
            <Button
              variant={method === 'password' ? 'primary' : 'secondary'}
              aria-pressed={method === 'password'}
              onClick={() => setMethod('password')}
            >
              Password
            </Button>
            <Button
              variant={method === 'code' ? 'primary' : 'secondary'}
              aria-pressed={method === 'code'}
              onClick={() => setMethod('code')}
            >
              Email code
            </Button>
          </div>
          {method === 'password' ? (
            <PasswordStep
              onSubmit={(v) =>
                handleStep(() => auth.client.signInWithPassword(v.email, v.password))
              }
            />
          ) : (
            <EmailCodeRequestStep
              onSubmit={(v) => handleStep(() => auth.client.signInWithEmailCode(v.email))}
            />
          )}
          <Link
            href="/forgot-password"
            className="self-start text-sm text-teal-700 hover:underline dark:text-teal-400"
          >
            Forgot password?
          </Link>
          <div className="flex flex-col gap-3 border-t border-zinc-200 pt-5 dark:border-zinc-800">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">New patient?</p>
            <Link
              href="/sign-up"
              className="rounded-md border border-teal-700 px-4 py-2 text-center font-medium text-teal-700 hover:bg-teal-50 dark:border-teal-400 dark:text-teal-400 dark:hover:bg-teal-950"
            >
              Create a patient account
            </Link>
          </div>
        </>
      ) : null}

      {stage === 'emailCode' ? (
        <CodeStep onSubmit={(v) => handleStep(() => auth.client.confirmSignIn(v.code))} />
      ) : null}

      {stage === 'newPassword' ? (
        <NewPasswordStep
          onSubmit={(v) => handleStep(() => auth.client.confirmSignIn(v.password))}
        />
      ) : null}

      {stage === 'needsConfirmation' ? (
        <Alert tone="info">
          Please confirm your email address first.{' '}
          <Link href="/sign-up" className="underline">
            Enter your confirmation code
          </Link>
          .
        </Alert>
      ) : null}

      {stage === 'needsReset' ? (
        <Alert tone="info">
          A password reset is required.{' '}
          <Link href="/forgot-password" className="underline">
            Reset your password
          </Link>
          .
        </Alert>
      ) : null}
    </div>
  );
}

function PasswordStep({
  onSubmit,
}: {
  onSubmit: (v: z.output<typeof passwordSignInSchema>) => Promise<void>;
}) {
  const form = useForm({ resolver: zodResolver(passwordSignInSchema) });
  const { errors, isSubmitting } = form.formState;
  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...form.register('email')}
      />
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...form.register('password')}
      />
      <Button type="submit" busy={isSubmitting}>
        Sign in
      </Button>
    </form>
  );
}

function EmailCodeRequestStep({
  onSubmit,
}: {
  onSubmit: (v: z.output<typeof emailOnlySchema>) => Promise<void>;
}) {
  const form = useForm({ resolver: zodResolver(emailOnlySchema) });
  const { errors, isSubmitting } = form.formState;
  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        hint="We will email you a one-time sign-in code."
        error={errors.email?.message}
        {...form.register('email')}
      />
      <Button type="submit" busy={isSubmitting}>
        Email me a code
      </Button>
    </form>
  );
}

function CodeStep({
  onSubmit,
}: {
  onSubmit: (v: z.output<typeof codeFormSchema>) => Promise<void>;
}) {
  const form = useForm({ resolver: zodResolver(codeFormSchema) });
  const { errors, isSubmitting } = form.formState;
  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <Alert tone="info">Check your email for the sign-in code.</Alert>
      <Field
        label="Sign-in code"
        inputMode="numeric"
        autoComplete="one-time-code"
        error={errors.code?.message}
        {...form.register('code')}
      />
      <Button type="submit" busy={isSubmitting}>
        Verify and sign in
      </Button>
    </form>
  );
}

function NewPasswordStep({
  onSubmit,
}: {
  onSubmit: (v: z.output<typeof newPasswordSchema>) => Promise<void>;
}) {
  const form = useForm({ resolver: zodResolver(newPasswordSchema) });
  const { errors, isSubmitting } = form.formState;
  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <Alert tone="info">Welcome! Choose a permanent password to finish signing in.</Alert>
      <Field
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 8 characters with upper- and lowercase letters, a number and a symbol."
        error={errors.password?.message}
        {...form.register('password')}
      />
      <Field
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        {...form.register('confirmPassword')}
      />
      <Button type="submit" busy={isSubmitting}>
        Set password and sign in
      </Button>
    </form>
  );
}
