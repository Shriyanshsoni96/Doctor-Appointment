'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import {
  ApiError,
  personNameSchema,
  type Account,
  type CompleteSignUpRequest,
} from '@medicare/shared';
import { z } from 'zod';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { useApi } from '@/lib/api/ApiProvider';
import { useAuth } from '@/lib/auth/AuthProvider';
import { optionalPhone } from '@/lib/auth/schemas';

/** The server finished the setup, but the new tokens still carry no role. */
class RoleMissingError extends Error {}

/** Errors that another attempt cannot fix: the user was refused, or the session is gone. */
const FINAL_CODES: readonly string[] = ['FORBIDDEN', 'ACCOUNT_DISABLED', 'UNAUTHENTICATED'];

type Correctable = 'name' | 'phone';

/** The sign-up details the server could not store; empty if this is any other kind of error. */
function fieldsToCorrect(error: Error | null): Correctable[] {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_ERROR') return [];
  const details = Array.isArray(error.details) ? error.details : [];
  return (['name', 'phone'] as const).filter((field) => details.some((d) => d.path === field));
}

function messageFor(error: Error): string {
  if (error instanceof RoleMissingError) {
    return 'Your account is ready. Please sign out and sign in again to continue.';
  }
  if (error instanceof ApiError) {
    if (error.code === 'UNAUTHENTICATED') return 'Your session has ended. Please sign in again.';
    if (FINAL_CODES.includes(error.code)) return error.message;
  }
  return 'We could not finish setting up your account. Please try again.';
}

/**
 * Shown to a signed-in user without a role: their sign-up was interrupted after the email was
 * confirmed. Asks the API once to finish it, then renews the tokens so they contain the role;
 * the surrounding screen reacts to the new session. The API decides who is eligible.
 */
export function CompleteSignUp() {
  const api = useApi();
  const { renewSession, signOut } = useAuth();
  const setup = useMutation<void, Error, CompleteSignUpRequest>({
    mutationFn: async (corrections) => {
      await api.send<Account>('POST', '/me/complete-sign-up', { body: corrections });
      const session = await renewSession();
      if (session && !session.role) throw new RoleMissingError();
    },
  });

  const { mutate } = setup;
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    mutate({});
  }, [mutate]);

  if (!setup.isError) {
    return <Alert tone="info">Finishing your account setup…</Alert>;
  }

  const fields = fieldsToCorrect(setup.error);
  const isFinal = setup.error instanceof ApiError && FINAL_CODES.includes(setup.error.code);
  return (
    <div className="flex flex-col gap-4">
      {fields.length > 0 ? (
        <CorrectionForm fields={fields} onSubmit={mutate} />
      ) : (
        <>
          <Alert>{messageFor(setup.error)}</Alert>
          {isFinal ? null : (
            // Repeats the same request, including any corrections the user already typed.
            <Button onClick={() => mutate(setup.variables)}>Try again</Button>
          )}
        </>
      )}
      <Button variant="secondary" onClick={() => void signOut()}>
        Sign out
      </Button>
    </div>
  );
}

const correctionSchema = z.object({
  name: personNameSchema.optional(),
  phone: optionalPhone.optional(),
});

function CorrectionForm({
  fields,
  onSubmit,
}: {
  fields: Correctable[];
  onSubmit: (corrections: CompleteSignUpRequest) => void;
}) {
  const form = useForm({ resolver: zodResolver(correctionSchema) });
  const { errors } = form.formState;
  const askPhone = fields.includes('phone');

  function submit(values: z.output<typeof correctionSchema>) {
    onSubmit({
      ...(values.name === undefined ? {} : { name: values.name }),
      // A field left empty is the user's explicit choice to have no phone number.
      ...(askPhone ? { phone: values.phone ?? null } : {}),
    });
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4">
      <Alert>We could not save some of your sign-up details. Please enter them again.</Alert>
      {fields.includes('name') ? (
        <Field
          label="Full name"
          autoComplete="name"
          hint="2 to 80 characters"
          error={errors.name?.message}
          {...form.register('name')}
        />
      ) : null}
      {askPhone ? (
        <Field
          label="Mobile number (optional)"
          type="tel"
          autoComplete="tel"
          hint="International format, e.g. +919812345678. Leave empty to continue without one."
          error={errors.phone?.message}
          {...form.register('phone')}
        />
      ) : null}
      <Button type="submit">Save and continue</Button>
    </form>
  );
}
