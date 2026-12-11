'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { SLOT_MINUTES, emailSchema, personNameSchema } from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { SelectField } from '@/components/ui/Inputs';
import { DEMO_MODE, DEMO_PASSWORD } from '@/demo/accounts';
import { errorText, idempotencyKey, useAction } from '@/lib/api/hooks';
import { optionalPhone } from '@/lib/auth/schemas';
import { CITIES, SPECIALTIES } from '@/lib/catalog';

/** Typed text that must be a number; blank is an error, not zero. */
const numberText = (max: number) =>
  z
    .string()
    .trim()
    .min(1, 'Enter a number')
    .transform(Number)
    .pipe(z.number('Enter a number').min(0).max(max));

const schema = z.object({
  name: personNameSchema,
  email: emailSchema,
  phone: optionalPhone,
  specialty: z.enum(SPECIALTIES),
  city: z.enum(CITIES),
  qualifications: z.string().trim().min(2, 'Enter at least one qualification'),
  experienceYears: numberText(70),
  feeRupees: numberText(10_000),
  slotMinutes: numberText(30),
});

export function CreateDoctorDialog({ onClose }: { onClose: () => void }) {
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      phone: '',
      specialty: SPECIALTIES[0],
      city: CITIES[0],
      slotMinutes: '30',
    },
  });
  const { errors } = form.formState;
  const create = useAction((api, v: z.output<typeof schema>) =>
    api.send('POST', '/admin/doctors', {
      body: {
        name: v.name,
        email: v.email,
        ...(v.phone ? { phone: v.phone } : {}),
        specialty: v.specialty,
        city: v.city,
        qualifications: v.qualifications
          .split(',')
          .map((q) => q.trim())
          .filter(Boolean),
        experienceYears: v.experienceYears,
        feePaise: Math.round(v.feeRupees * 100),
        slotMinutes: v.slotMinutes,
      },
      idempotencyKey: idempotencyKey(),
    }),
  );
  return (
    <Dialog title="Add a doctor" onClose={onClose}>
      <form
        noValidate
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) =>
          void form.handleSubmit((values) => create.mutate(values, { onSuccess: onClose }))(e)
        }
      >
        <Field label="Full name" error={errors.name?.message} {...form.register('name')} />
        <Field
          label="Email"
          type="email"
          error={errors.email?.message}
          {...form.register('email')}
        />
        <Field
          label="Mobile number (optional)"
          type="tel"
          placeholder="+919812345678"
          error={errors.phone?.message}
          {...form.register('phone')}
        />
        <Field
          label="Qualifications"
          hint="Separate with commas"
          error={errors.qualifications?.message}
          {...form.register('qualifications')}
        />
        <SelectField label="Specialty" {...form.register('specialty')}>
          {SPECIALTIES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </SelectField>
        <SelectField label="City" {...form.register('city')}>
          {CITIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </SelectField>
        <Field
          label="Years of experience"
          type="number"
          error={errors.experienceYears?.message}
          {...form.register('experienceYears')}
        />
        <Field
          label="Fee (₹)"
          type="number"
          error={errors.feeRupees?.message}
          {...form.register('feeRupees')}
        />
        <SelectField label="Visit length" {...form.register('slotMinutes')}>
          {SLOT_MINUTES.map((m) => (
            <option key={m} value={m}>
              {m} minutes
            </option>
          ))}
        </SelectField>
        <div className="flex flex-col gap-3 sm:col-span-2">
          {DEMO_MODE ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              The doctor can sign in with this email and the password{' '}
              <code className="font-mono">{DEMO_PASSWORD}</code>, then open slots under Schedule.
            </p>
          ) : null}
          {create.error ? <Alert>{errorText(create.error)}</Alert> : null}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={onClose}>
              Go back
            </Button>
            <Button type="submit" busy={create.isPending}>
              Add doctor
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
