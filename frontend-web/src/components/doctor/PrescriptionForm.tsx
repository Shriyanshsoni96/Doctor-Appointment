'use client';

import { useState } from 'react';
import { todayInIndia, type Prescription } from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { TextAreaField } from '@/components/ui/Inputs';
import { errorText, idempotencyKey, useAction } from '@/lib/api/hooks';

interface Row {
  key: string;
  name: string;
  dosage: string;
  frequency: string;
  durationDays: string;
  instructions: string;
}
const emptyRow = (): Row => ({
  key: crypto.randomUUID(),
  name: '',
  dosage: '',
  frequency: '',
  durationDays: '7',
  instructions: '',
});

/** Write a new prescription, or edit `existing` (versioned, DOC-7). */
export function PrescriptionForm({
  appointmentId,
  existing,
  onClose,
}: {
  appointmentId: string;
  existing?: Prescription;
  onClose: () => void;
}) {
  const [diagnosis, setDiagnosis] = useState(existing?.diagnosis ?? '');
  const [advice, setAdvice] = useState(existing?.advice ?? '');
  const [followUpDate, setFollowUpDate] = useState(existing?.followUpDate ?? '');
  const [rows, setRows] = useState<Row[]>(
    () =>
      existing?.medicines.map((m) => ({
        ...emptyRow(),
        ...m,
        instructions: m.instructions ?? '',
        durationDays: String(m.durationDays),
      })) ?? [emptyRow()],
  );

  const save = useAction((api) => {
    const body = {
      diagnosis: diagnosis.trim(),
      medicines: rows.map((row) => ({
        name: row.name.trim(),
        dosage: row.dosage.trim(),
        frequency: row.frequency.trim(),
        durationDays: Number(row.durationDays),
        ...(row.instructions.trim() ? { instructions: row.instructions.trim() } : {}),
      })),
      ...(advice.trim() ? { advice: advice.trim() } : {}),
      ...(followUpDate ? { followUpDate } : {}),
    };
    const path = `/appointments/${appointmentId}/prescriptions`;
    return existing
      ? api.send('PATCH', `${path}/${existing.id}`, {
          body: { ...body, expectedVersion: existing.version },
        })
      : api.send('POST', path, { body, idempotencyKey: idempotencyKey() });
  });

  const update = (key: string, change: Partial<Row>) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, ...change } : row)));

  return (
    <Dialog title={existing ? 'Edit prescription' : 'Write a prescription'} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(undefined, { onSuccess: onClose });
        }}
      >
        <Field
          label="Diagnosis"
          required
          maxLength={500}
          value={diagnosis}
          onChange={(e) => setDiagnosis(e.target.value)}
        />
        {rows.map((row, i) => (
          <fieldset
            key={row.key}
            className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-200 p-3 [&_input]:w-full dark:border-zinc-700"
          >
            <legend className="px-1 text-sm font-medium">Medicine {i + 1}</legend>
            <Field
              label="Name"
              required
              maxLength={120}
              value={row.name}
              onChange={(e) => update(row.key, { name: e.target.value })}
            />
            <Field
              label="Dosage"
              required
              maxLength={60}
              placeholder="500 mg"
              value={row.dosage}
              onChange={(e) => update(row.key, { dosage: e.target.value })}
            />
            <Field
              label="Frequency"
              required
              maxLength={60}
              placeholder="Twice a day"
              value={row.frequency}
              onChange={(e) => update(row.key, { frequency: e.target.value })}
            />
            <Field
              label="Days"
              type="number"
              required
              min={1}
              max={365}
              value={row.durationDays}
              onChange={(e) => update(row.key, { durationDays: e.target.value })}
            />
            <div className="col-span-2">
              <Field
                label="Instructions (optional)"
                maxLength={300}
                value={row.instructions}
                onChange={(e) => update(row.key, { instructions: e.target.value })}
              />
            </div>
            {rows.length > 1 ? (
              <Button
                variant="link"
                aria-label={`Remove medicine ${i + 1}`}
                onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}
              >
                Remove
              </Button>
            ) : null}
          </fieldset>
        ))}
        <div>
          <Button
            variant="secondary"
            disabled={rows.length >= 30}
            onClick={() => setRows((all) => [...all, emptyRow()])}
          >
            Add another medicine
          </Button>
        </div>
        <TextAreaField
          label="Advice (optional)"
          maxLength={2000}
          value={advice}
          onChange={(e) => setAdvice(e.target.value)}
        />
        <Field
          label="Follow-up date (optional)"
          type="date"
          min={todayInIndia()}
          value={followUpDate}
          onChange={(e) => setFollowUpDate(e.target.value)}
        />
        {save.error ? <Alert>{errorText(save.error)}</Alert> : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Go back
          </Button>
          <Button type="submit" busy={save.isPending}>
            Save prescription
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
