import { z } from 'zod';
import { isoDateSchema } from './common.js';

/**
 * Medical report file rules (API_SPEC §4.5, ARCHITECTURE §8) — one definition for the web and
 * mobile forms, the upload-url endpoint and the S3 finalizer.
 *
 * A file name and a declared content type prove nothing about the content, so the finalizer
 * must also call matchesReportSignature() on the first bytes of the stored object.
 */

interface ReportFileType {
  /** Accepted file name endings, lower case. */
  extensions: readonly string[];
  /** Extension used in the S3 object key. */
  keyExtension: string;
  /** The bytes every file of this type starts with. */
  signature: readonly number[];
}

export const REPORT_CONTENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type ReportContentType = (typeof REPORT_CONTENT_TYPES)[number];

export const REPORT_FILE_TYPES: Readonly<Record<ReportContentType, ReportFileType>> = {
  'application/pdf': {
    extensions: ['.pdf'],
    keyExtension: 'pdf',
    signature: [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  },
  'image/jpeg': {
    extensions: ['.jpg', '.jpeg'],
    keyExtension: 'jpg',
    signature: [0xff, 0xd8, 0xff],
  },
  'image/png': {
    extensions: ['.png'],
    keyExtension: 'png',
    signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  },
};

/** 5 MB. */
export const REPORT_MAX_BYTES = 5 * 1024 * 1024;

/** How many leading bytes matchesReportSignature() needs (e.g. for a ranged S3 GetObject). */
export const REPORT_SIGNATURE_BYTES = Math.max(
  ...Object.values(REPORT_FILE_TYPES).map((type) => type.signature.length),
);

/** Why the finalizer rejected an uploaded file. */
export const REPORT_REJECT_REASONS = ['CONTENT_MISMATCH', 'SIZE_MISMATCH', 'TOO_LARGE'] as const;
export type ReportRejectReason = (typeof REPORT_REJECT_REASONS)[number];

/** True when the file content really starts like a file of the declared type. */
export function matchesReportSignature(contentType: ReportContentType, bytes: Uint8Array): boolean {
  return REPORT_FILE_TYPES[contentType].signature.every((byte, index) => bytes[index] === byte);
}

export const reportContentTypeSchema = z.enum(REPORT_CONTENT_TYPES, {
  error: 'Only PDF, JPG and PNG files are allowed',
});

export const reportSizeSchema = z
  .number()
  .int()
  .min(1, 'The file is empty')
  .max(REPORT_MAX_BYTES, 'The file must be 5 MB or smaller');

const isUnsafeFileNameChar = (char: string) =>
  char === '/' || char === '\\' || char < ' ' || char === '\u007f';

/** A plain file name: no path separators or control characters. */
const reportFileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((name) => !Array.from(name).some(isUnsafeFileNameChar), { error: 'Invalid file name' });

/** `POST /reports/upload-url` request body. Unknown fields are rejected. */
export const uploadReportRequestSchema = z
  .strictObject({
    fileName: reportFileNameSchema,
    contentType: reportContentTypeSchema,
    sizeBytes: reportSizeSchema,
    title: z.string().trim().min(1).max(120),
    reportDate: isoDateSchema.optional(),
  })
  .refine(
    ({ fileName, contentType }) =>
      REPORT_FILE_TYPES[contentType].extensions.some((ext) => fileName.toLowerCase().endsWith(ext)),
    { path: ['fileName'], error: 'The file extension does not match the file type' },
  );
export type UploadReportRequest = z.infer<typeof uploadReportRequestSchema>;
