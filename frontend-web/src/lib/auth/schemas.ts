import { z } from 'zod';
import { emailSchema, personNameSchema, phoneSchema } from '@careloop/shared';

/**
 * Form schemas for instant feedback. Cognito is authoritative (its password policy is in
 * infra/template.yaml: ≥ 8 chars with upper, lower, number and symbol).
 */
export const passwordSchema = z
  .string()
  .min(8, 'At least 8 characters')
  .regex(/[a-z]/, 'Include a lowercase letter')
  .regex(/[A-Z]/, 'Include an uppercase letter')
  .regex(/[0-9]/, 'Include a number')
  .regex(/[^A-Za-z0-9]/, 'Include a symbol');

export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6,8}$/, 'Enter the code from the email');

/** Text input where blank means "no phone number". */
export const optionalPhone = z
  .string()
  .trim()
  .transform((value) => (value === '' ? undefined : value))
  .pipe(phoneSchema.optional());

export const signUpFormSchema = z
  .object({
    name: personNameSchema,
    email: emailSchema,
    phone: optionalPhone,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    error: 'Passwords do not match',
  });
export type SignUpFormInput = z.input<typeof signUpFormSchema>;
export type SignUpFormValues = z.output<typeof signUpFormSchema>;

export const passwordSignInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
});

export const emailOnlySchema = z.object({ email: emailSchema });
export const codeFormSchema = z.object({ code: codeSchema });

export const newPasswordSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    error: 'Passwords do not match',
  });

export const resetPasswordSchema = z
  .object({ code: codeSchema, password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    error: 'Passwords do not match',
  });
