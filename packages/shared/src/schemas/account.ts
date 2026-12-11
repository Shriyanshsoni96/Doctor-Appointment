import { z } from 'zod';
import { ACCOUNT_STATUSES, GENDERS, ROLES } from '../enums.js';
import {
  dateOfBirthSchema,
  expectedVersionSchema,
  isoDateSchema,
  isoDateTimeSchema,
  personNameSchema,
  phoneSchema,
  userIdSchema,
} from './common.js';

/**
 * `PATCH /me` request body (API_SPEC §4.1). Unknown fields are rejected.
 * An absent field is left unchanged; `null` clears an optional field. `name` cannot be cleared.
 */
export const updateMeRequestSchema = z
  .strictObject({
    name: personNameSchema.optional(),
    phone: phoneSchema.nullable().optional(),
    dateOfBirth: dateOfBirthSchema.nullable().optional(),
    gender: z.enum(GENDERS).nullable().optional(),
    expectedVersion: expectedVersionSchema,
  })
  .refine(
    (body) =>
      body.name !== undefined ||
      body.phone !== undefined ||
      body.dateOfBirth !== undefined ||
      body.gender !== undefined,
    { error: 'At least one field to update is required' },
  );
export type UpdateMeRequest = z.infer<typeof updateMeRequestSchema>;

/**
 * `POST /me/complete-sign-up` request body (API_SPEC §4.1); the body may be omitted. The fields
 * are corrections the user types when the value given at sign-up cannot be stored; `phone: null`
 * means "continue without a phone number".
 */
export const completeSignUpRequestSchema = z.strictObject({
  name: personNameSchema.optional(),
  phone: phoneSchema.nullable().optional(),
});
export type CompleteSignUpRequest = z.infer<typeof completeSignUpRequestSchema>;

/** Private account DTO returned by `GET /me` (API_SPEC §4.1). */
export const accountSchema = z.object({
  id: userIdSchema,
  role: z.enum(ROLES),
  status: z.enum(ACCOUNT_STATUSES),
  email: z.email(),
  name: z.string(),
  phone: z.string().optional(),
  dateOfBirth: isoDateSchema.optional(),
  gender: z.enum(GENDERS).optional(),
  unreadNotifications: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type Account = z.infer<typeof accountSchema>;
