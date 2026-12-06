/**
 * Error codes and their HTTP status, exactly as listed in docs/API_SPEC.md §2.
 * The backend throws these; clients switch on `code`, never on message text.
 */
export const ERROR_HTTP_STATUS = {
  VALIDATION_ERROR: 400,
  INVALID_CURSOR: 400,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  ACCOUNT_DISABLED: 403,
  NOT_FOUND: 404,
  SLOT_UNAVAILABLE: 409,
  INVALID_STATE_TRANSITION: 409,
  VERSION_CONFLICT: 409,
  HOLD_EXPIRED: 409,
  IDEMPOTENCY_IN_PROGRESS: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  EMAIL_EXISTS: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  PAYMENT_VERIFICATION_FAILED: 422,
  BUSINESS_RULE_VIOLATION: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  UPSTREAM_ERROR: 502,
} as const;

export type ErrorCode = keyof typeof ERROR_HTTP_STATUS;

/** Client-side only: the request never reached the API (offline, DNS, CORS). */
export const NETWORK_ERROR = 'NETWORK_ERROR' as const;
export type ClientErrorCode = ErrorCode | typeof NETWORK_ERROR;

export const ERROR_CODES = Object.keys(ERROR_HTTP_STATUS) as ErrorCode[];

export function isErrorCode(value: unknown): value is ErrorCode {
  return (
    typeof value === 'string' && Object.prototype.hasOwnProperty.call(ERROR_HTTP_STATUS, value)
  );
}

export function httpStatusFor(code: ErrorCode): number {
  return ERROR_HTTP_STATUS[code];
}

export interface ErrorDetail {
  path: string;
  issue: string;
}

/** Wire format of every error response: `{ error: { code, message, details?, requestId } }`. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: ErrorDetail[] | Record<string, unknown>;
    requestId: string;
  };
}
