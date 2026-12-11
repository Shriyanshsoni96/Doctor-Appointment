import { useId, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const CONTROL =
  'rounded-md border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900';

export function SelectField({
  label,
  children,
  ...select
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select id={id} className={CONTROL} {...select}>
        {children}
      </select>
    </div>
  );
}

export function TextAreaField({
  label,
  ...textarea
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <textarea id={id} rows={3} className={CONTROL} {...textarea} />
    </div>
  );
}
