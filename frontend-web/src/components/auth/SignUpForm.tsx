'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { emailSchema } from '@careloop/shared';
import { DemoCodeHint } from '@/components/demo/DemoLogins';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { DEMO_MODE } from '@/demo/accounts';
import { useAuth } from '@/lib/auth/AuthProvider';
import { authErrorMessage, confirmErrorMessage, isSetupInterrupted } from '@/lib/auth/errors';
import {
  codeSchema,
  signUpFormSchema,
  type SignUpFormInput,
  type SignUpFormValues,
} from '@/lib/auth/schemas';

const confirmSchema = z.object({ email: emailSchema, code: codeSchema });

type Stage =
  { name: 'form' } | { name: 'confirm'; email: string } | { name: 'done'; interrupted: boolean };

/**
 * Patient self sign-up → 6-digit email code → confirmed. On confirmation, the Cognito
 * PostConfirmation trigger creates the PATIENT account (backend); the UI only collects input.
 * If the trigger fails, the email is confirmed anyway and the setup is finished at sign-in.
 */
export function SignUpForm() {
  const [stage, setStage] = useState<Stage>({ name: 'form' });

  if (stage.name === 'done' && stage.interrupted) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="info">
          Your email is confirmed. Sign in to finish setting up your account.
        </Alert>
        <Link href="/sign-in" className="text-sm text-teal-700 hover:underline dark:text-teal-400">
          Sign in
        </Link>
      </div>
    );
  }
  if (stage.name === 'done') {
    return (
      <Alert tone="success">
        Your email is confirmed and your patient account is ready.{' '}
        <Link href="/sign-in" className="underline">
          Sign in
        </Link>
        .
      </Alert>
    );
  }
  if (stage.name === 'confirm') {
    return (
      <ConfirmStep
        email={stage.email}
        onDone={(interrupted) => setStage({ name: 'done', interrupted })}
      />
    );
  }
  return (
    <DetailsStep
      onCodeSent={(email) => setStage({ name: 'confirm', email })}
      onHaveCode={() => setStage({ name: 'confirm', email: '' })}
    />
  );
}

function DetailsStep({
  onCodeSent,
  onHaveCode,
}: {
  onCodeSent: (email: string) => void;
  onHaveCode: () => void;
}) {
  const { client } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<SignUpFormInput, unknown, SignUpFormValues>({
    resolver: zodResolver(signUpFormSchema),
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: SignUpFormValues) {
    setError(null);
    try {
      await client.signUp({
        email: values.email,
        password: values.password,
        name: values.name,
        phone: values.phone,
      });
      onCodeSent(values.email);
    } catch (e) {
      setError(authErrorMessage(e));
    }
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      {error ? <Alert>{error}</Alert> : null}
      <Field
        label="Full name"
        autoComplete="name"
        error={errors.name?.message}
        {...form.register('name')}
      />
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...form.register('email')}
      />
      <Field
        label="Mobile number (optional)"
        type="tel"
        autoComplete="tel"
        hint="International format, e.g. +919812345678"
        error={errors.phone?.message}
        {...form.register('phone')}
      />
      <Field
        label="Password"
        type="password"
        autoComplete="new-password"
        hint="At least 8 characters with upper- and lowercase letters, a number and a symbol."
        error={errors.password?.message}
        {...form.register('password')}
      />
      <Field
        label="Confirm password"
        type="password"
        autoComplete="new-password"
        error={errors.confirmPassword?.message}
        {...form.register('confirmPassword')}
      />
      <Button type="submit" busy={isSubmitting}>
        Create account
      </Button>
      <div className="flex justify-between text-sm">
        <Link href="/sign-in" className="text-teal-700 hover:underline dark:text-teal-400">
          Already registered? Sign in
        </Link>
        <Button variant="link" onClick={onHaveCode}>
          I have a code
        </Button>
      </div>
    </form>
  );
}

function ConfirmStep({ email, onDone }: { email: string; onDone: (interrupted: boolean) => void }) {
  const { client } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(
    email && !DEMO_MODE ? `We emailed a 6-digit code to ${email}.` : null,
  );
  const form = useForm({
    resolver: zodResolver(confirmSchema),
    defaultValues: { email, code: '' },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: z.output<typeof confirmSchema>) {
    setError(null);
    try {
      await client.confirmSignUp(values.email, values.code);
      onDone(false);
    } catch (e) {
      if (isSetupInterrupted(e)) onDone(true);
      else setError(confirmErrorMessage(e));
    }
  }

  async function resend() {
    setError(null);
    const valid = await form.trigger('email');
    if (!valid) return;
    try {
      await client.resendSignUpCode(form.getValues('email'));
      setInfo('A new code is on its way.');
    } catch (e) {
      setError(authErrorMessage(e));
    }
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      {error ? <Alert>{error}</Alert> : null}
      {info ? <Alert tone="info">{info}</Alert> : null}
      <DemoCodeHint />
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...form.register('email')}
      />
      <Field
        label="Confirmation code"
        inputMode="numeric"
        autoComplete="one-time-code"
        error={errors.code?.message}
        {...form.register('code')}
      />
      <Button type="submit" busy={isSubmitting}>
        Confirm email
      </Button>
      <Button variant="link" onClick={() => void resend()}>
        Resend code
      </Button>
    </form>
  );
}
