import { httpStatusFor, type ErrorCode, type ErrorDetail } from '@careloop/shared';

/**
 * The only error type domain code should throw on purpose.
 * The handler wrapper maps it to `{ error: { code, message, details, requestId } }`.
 * Messages are shown to users — never put medical data, tokens or internals in them.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: ErrorDetail[] | Record<string, unknown> | undefined;

  constructor(code: ErrorCode, message: string, details?: ErrorDetail[] | Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = httpStatusFor(code);
    this.details = details;
  }
}

export const unauthenticated = (message = 'Authentication required') =>
  new AppError('UNAUTHENTICATED', message);

export const forbidden = (message = 'You are not allowed to perform this action') =>
  new AppError('FORBIDDEN', message);

/** Also used for records the caller may not see, so existence is never leaked. */
export const notFound = (resource = 'Resource') =>
  new AppError('NOT_FOUND', `${resource} not found`);

export const validationError = (details: ErrorDetail[], message = 'Request validation failed') =>
  new AppError('VALIDATION_ERROR', message, details);
