'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  ApiError,
  GENDERS,
  isoDateSchema,
  personNameSchema,
  phoneSchema,
  type Account,
  type UpdateMeRequest,
} from '@medicare/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { useApi } from '@/lib/api/ApiProvider';

export const ME_QUERY_KEY = ['me'] as const;

const blankToUndefined = (value: string) => (value.trim() === '' ? undefined : value.trim());

const formSchema = z.object({
  name: personNameSchema,
  phone: z.string().transform(blankToUndefined).pipe(phoneSchema.optional()),
  dateOfBirth: z.string().transform(blankToUndefined).pipe(isoDateSchema.optional()),
  gender: z
    .union([z.enum(GENDERS), z.literal('')])
    .transform((value) => (value === '' ? undefined : value)),
});
type FormInput = z.input<typeof formSchema>;
type FormValues = z.output<typeof formSchema>;

const GENDER_LABEL: Record<(typeof GENDERS)[number], string> = {
  MALE: 'Male',
  FEMALE: 'Female',
  OTHER: 'Other',
  UNDISCLOSED: 'Prefer not to say',
};

/** Blank + something stored = clear it (null). Blank + nothing stored = leave the field out. */
const valueOrClear = <T,>(value: T | undefined, stored: T | undefined) =>
  value ?? (stored === undefined ? undefined : null);

function toFormInput(account: Account): FormInput {
  return {
    name: account.name,
    phone: account.phone ?? '',
    dateOfBirth: account.dateOfBirth ?? '',
    gender: account.gender ?? '',
  };
}

/** GET /me + PATCH /me with optimistic locking (expectedVersion). */
export function AccountForm() {
  const api = useApi();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );

  const me = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: () => api.getData<{ account: Account }>('/me'),
  });
  const account = me.data?.account;

  const form = useForm<FormInput, unknown, FormValues>({ resolver: zodResolver(formSchema) });
  const { errors, isDirty } = form.formState;

  useEffect(() => {
    if (account) form.reset(toFormInput(account));
  }, [account, form]);

  const save = useMutation({
    mutationFn: (body: UpdateMeRequest) => api.send<Account>('PATCH', '/me', { body }),
    onSuccess: (updated) => {
      queryClient.setQueryData(ME_QUERY_KEY, { account: updated });
      setNotice({ tone: 'success', text: 'Your details were saved.' });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
        const current = (error.details as { current?: Account } | undefined)?.current;
        if (current) queryClient.setQueryData(ME_QUERY_KEY, { account: current });
        setNotice({
          tone: 'info',
          text: 'Your details were changed elsewhere. We loaded the latest version — please review and save again.',
        });
        return;
      }
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Could not save. Please try again.',
      });
    },
  });

  if (me.isPending) return <p role="status">Loading your account…</p>;
  if (me.isError || !account) {
    return <Alert>We could not load your account. Please refresh the page.</Alert>;
  }

  function onSubmit(values: FormValues) {
    if (!account) return;
    setNotice(null);
    save.mutate({
      name: values.name,
      phone: valueOrClear(values.phone, account.phone),
      dateOfBirth: valueOrClear(values.dateOfBirth, account.dateOfBirth),
      gender: valueOrClear(values.gender, account.gender),
      expectedVersion: account.version,
    });
  }

  return (
    <section className="flex max-w-xl flex-col gap-6">
      <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
        <dt className="text-zinc-500">Email</dt>
        <dd>{account.email}</dd>
        <dt className="text-zinc-500">Role</dt>
        <dd>{account.role}</dd>
      </dl>

      <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
        {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}
        <Field
          label="Full name"
          autoComplete="name"
          error={errors.name?.message}
          {...form.register('name')}
        />
        <Field
          label="Mobile number"
          type="tel"
          autoComplete="tel"
          hint="International format, e.g. +919812345678"
          error={errors.phone?.message}
          {...form.register('phone')}
        />
        <Field
          label="Date of birth"
          type="date"
          error={errors.dateOfBirth?.message}
          {...form.register('dateOfBirth')}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor="gender" className="text-sm font-medium">
            Gender
          </label>
          <select
            id="gender"
            className="rounded-md border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
            {...form.register('gender')}
          >
            <option value="">Not specified</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>
                {GENDER_LABEL[g]}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" busy={save.isPending} disabled={!isDirty}>
          Save changes
        </Button>
      </form>
    </section>
  );
}
