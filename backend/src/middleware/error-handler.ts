import type { APIGatewayProxyResult } from 'aws-lambda';
import type { ApiErrorBody } from '@careloop/shared';
import { AppError } from '../lib/app-error.js';
import { jsonResponse } from '../lib/http.js';
import { logger } from '../lib/logger.js';

/**
 * Converts any thrown value into the uniform error response (API_SPEC §2).
 * - AppError → its own code/status/message (safe, user-facing).
 * - Anything else → 500 INTERNAL_ERROR with a generic message; the real error
 *   is logged (name, message, stack) but never returned to the client.
 */
export function toErrorResult(
  error: unknown,
  requestId: string,
  headers: Record<string, string> = {},
): APIGatewayProxyResult {
  if (error instanceof AppError) {
    const body: ApiErrorBody = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
        requestId,
      },
    };
    const log = error.status >= 500 ? logger.error.bind(logger) : logger.warn.bind(logger);
    log('Request failed', { requestId, code: error.code, status: error.status });
    return jsonResponse(error.status, body, headers);
  }

  logger.error('Unhandled error', {
    requestId,
    errorName: error instanceof Error ? error.name : typeof error,
    errorMessage: error instanceof Error ? error.message : 'non-Error thrown',
    stack: error instanceof Error ? error.stack : undefined,
  });
  const body: ApiErrorBody = {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      requestId,
    },
  };
  return jsonResponse(500, body, headers);
}
