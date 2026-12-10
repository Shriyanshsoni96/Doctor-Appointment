'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  ApiError,
  DATE_OF_BIRTH_MIN,
  GENDERS,
  dateOfBirthSchema,
  personNameSchema,
  phoneSchema,
  todayInIndia,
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
  dateOfBirth: z.string().transform(blankToUndefined).pipe(dateOfBirthSchema.optional()),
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

const FIELD_LABEL: Record<keyof FormInput, string> = {
  name: 'Full name',
  phone: 'Mobile number',
  dateOfBirth: 'Date of birth',
  gender: 'Gender',
};
const FIELDS = Object.keys(FIELD_LABEL) as (keyof FormInput)[];

function displayValue(values: FormInput, field: keyof FormInput): string {
  const value = values[field];
  if (value === '') return 'empty';
  return field === 'gender' ? GENDER_LABEL[value as (typeof GENDERS)[number]] : value;
}

interface Notice {
  tone: 'success' | 'error' | 'info';
  text: string;
  /** After a version conflict: the same field was edited here and saved elsewhere. */
  savedElsewhere?: string[];
  canDiscard?: boolean;
}

/**
 * GET /me + PATCH /me with optimistic locking (expectedVersion).
 *
 * Typed input is never replaced without the user's choice (ARCHITECTURE §10, profile policy):
 * - a background reload does not touch a form with unsaved edits. Saving still sends the
 *   version those edits started from, so a change made elsewhere is reported as a conflict;
 * - on a conflict, untouched fields take the saved values, edits stay, and the user decides
 *   whether to save again or discard.
 */
export function AccountForm() {
  const api = useApi();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<Notice | null>(null);
  /** The saved account the form's current content is based on. */
  const baseRef = useRef<Account | null>(null);

  const me = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: () => api.getData<{ account: Account }>('/me'),
  });
  const account = me.data?.account;

  const form = useForm<FormInput, unknown, FormValues>({ resolver: zodResolver(formSchema) });
  const { errors, isDirty } = form.formState;

  useEffect(() => {
    if (!account || isDirty) return;
    // A reload that started before the last save must not bring the old values back.
    if (baseRef.current && account.version < baseRef.current.version) return;
    baseRef.current = account;
    form.reset(toFormInput(account));
  }, [account, form, isDirty]);

  function loadSaved(saved: Account) {
    baseRef.current = saved;
    form.reset(toFormInput(saved));
    queryClient.setQueryData(ME_QUERY_KEY, { account: saved });
  }

  function mergeConflict(saved: Account) {
    const before = toFormInput(baseRef.current ?? saved);
    const mine = form.getValues();
    const theirs = toFormInput(saved);
    const kept = FIELDS.filter((f) => mine[f] !== before[f] && mine[f] !== theirs[f]);
    loadSaved(saved);
    for (const field of kept) form.setValue(field, mine[field], { shouldDirty: true });
    setNotice({
      tone: 'info',
      text:
        kept.length > 0
          ? 'Your details were changed elsewhere. We loaded the latest version and kept your unsaved edits — please review and save again.'
          : 'Your details were changed elsewhere. We loaded the latest version — please review.',
      savedElsewhere: kept
        .filter((f) => theirs[f] !== before[f])
        .map((f) => `${FIELD_LABEL[f]}: ${displayValue(theirs, f)}`),
      canDiscard: kept.length > 0,
    });
  }

  const save = useMutation({
    mutationFn: (body: UpdateMeRequest) => api.send<Account>('PATCH', '/me', { body }),
    onSuccess: (updated) => {
      loadSaved(updated);
      setNotice({ tone: 'success', text: 'Your details were saved.' });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
        const current = (error.details as { current?: Account } | undefined)?.current;
        if (current) {
          mergeConflict(current);
          return;
        }
      }
      setNotice({
        tone: 'error',
        text: error instanceof ApiError ? error.message : 'Could not save. Please try again.',
      });
    },
  });

  if (me.isPending) return <p role="status">Loading your account…</p>;
  // Only when nothing was ever loaded: a failed background reload keeps the form and its edits.
  if (!account) {
    return <Alert>We could not load your account. Please refresh the page.</Alert>;
  }

  function onSubmit(values: FormValues) {
    const base = baseRef.current;
    if (!base) return;
    setNotice(null);
    save.mutate({
      name: values.name,
      phone: valueOrClear(values.phone, base.phone),
      dateOfBirth: valueOrClear(values.dateOfBirth, base.dateOfBirth),
      gender: valueOrClear(values.gender, base.gender),
      expectedVersion: base.version,
    });
  }

  function discardEdits() {
    if (baseRef.current) form.reset(toFormInput(baseRef.current));
    setNotice(null);
  }

  return (
    <section className="flex max-w-xl flex-col gap-6">
      <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
        <dt className="text-zinc-500">Email</dt>
        <dd>{account.email}</dd>
        <dt className="text-zinc-500">Role</dt>
        <dd>{account.role}</dd>
      </dl>

      <form noValidate onSubmit={(e) => void form.handleSubmit(onSubmit)(e)}>
        {/* Locked while saving, so nothing typed meanwhile is lost when the result arrives. */}
        <fieldset disabled={save.isPending} className="flex flex-col gap-4">
          {notice ? (
            <Alert tone={notice.tone}>
              {notice.text}
              {notice.savedElsewhere && notice.savedElsewhere.length > 0 ? (
                <>
                  <span className="mt-2 block">Currently saved:</span>
                  <ul className="list-disc pl-5">
                    {notice.savedElsewhere.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              {notice.canDiscard ? (
                <Button variant="link" onClick={discardEdits}>
                  Discard my edits
                </Button>
              ) : null}
            </Alert>
          ) : null}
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
            min={DATE_OF_BIRTH_MIN}
            max={todayInIndia()}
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
        </fieldset>
      </form>
    </section>
  );
}
