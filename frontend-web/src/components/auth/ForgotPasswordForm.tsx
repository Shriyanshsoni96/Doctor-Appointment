'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { useAuth } from '@/lib/auth/AuthProvider';
import { authErrorMessage } from '@/lib/auth/errors';
import { emailOnlySchema, resetPasswordSchema } from '@/lib/auth/schemas';

type Stage = { name: 'request' } | { name: 'reset'; email: string } | { name: 'done' };

/** Forgot password: request a code by email, then set a new password with it. */
export function ForgotPasswordForm() {
  const { client } = useAuth();
  const [stage, setStage] = useState<Stage>({ name: 'request' });
  const [error, setError] = useState<string | null>(null);

  const requestForm = useForm({ resolver: zodResolver(emailOnlySchema) });
  const resetForm = useForm({ resolver: zodResolver(resetPasswordSchema) });

  async function onRequest(values: z.output<typeof emailOnlySchema>) {
    setError(null);
    try {
      await client.requestPasswordReset(values.email);
      setStage({ name: 'reset', email: values.email });
    } catch (e) {
      setError(authErrorMessage(e));
    }
  }

  async function onReset(email: string, values: z.output<typeof resetPasswordSchema>) {
    setError(null);
    try {
      await client.confirmPasswordReset(email, values.code, values.password);
      setStage({ name: 'done' });
    } catch (e) {
      setError(authErrorMessage(e));
    }
  }

  if (stage.name === 'done') {
    return (
      <Alert tone="success">
        Your password was changed.{' '}
        <Link href="/sign-in" className="underline">
          Sign in
        </Link>
        .
      </Alert>
    );
  }

  if (stage.name === 'reset') {
    const { errors, isSubmitting } = resetForm.formState;
    return (
      <form
        noValidate
        onSubmit={resetForm.handleSubmit((v) => onReset(stage.email, v))}
        className="flex flex-col gap-4"
      >
        {error ? <Alert>{error}</Alert> : null}
        {/* Same wording whether or not the email is registered (no account enumeration). */}
        <Alert tone="info">
          If an account exists for {stage.email}, we emailed it a reset code.
        </Alert>
        <Field
          label="Reset code"
          inputMode="numeric"
          autoComplete="one-time-code"
          error={errors.code?.message}
          {...resetForm.register('code')}
        />
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...resetForm.register('password')}
        />
        <Field
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...resetForm.register('confirmPassword')}
        />
        <Button type="submit" busy={isSubmitting}>
          Change password
        </Button>
      </form>
    );
  }

  const { errors, isSubmitting } = requestForm.formState;
  return (
    <form noValidate onSubmit={requestForm.handleSubmit(onRequest)} className="flex flex-col gap-4">
      {error ? <Alert>{error}</Alert> : null}
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...requestForm.register('email')}
      />
      <Button type="submit" busy={isSubmitting}>
        Send reset code
      </Button>
      <Link href="/sign-in" className="text-sm text-teal-700 hover:underline dark:text-teal-400">
        Back to sign in
      </Link>
    </form>
  );
}
