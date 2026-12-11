import type { APIGatewayProxyEvent } from 'aws-lambda';
import { idempotencyKeySchema } from '@careloop/shared';
import { AppError, validationError } from '../lib/app-error.js';
import { getHeader } from '../lib/http.js';

/**
 * Reads the `Idempotency-Key` header (UUID). Endpoints marked 🔁 in API_SPEC
 * call this with `required = true`. The DynamoDB-backed store that claims,
 * replays and rejects reused keys (DATABASE.md §11) is implemented in Phase 3.
 */
export function getIdempotencyKey(
  event: Pick<APIGatewayProxyEvent, 'headers'>,
  required: boolean,
): string | undefined {
  const value = getHeader(event.headers, 'Idempotency-Key');
  if (value === undefined || value === '') {
    if (required) {
      throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required');
    }
    return undefined;
  }
  const parsed = idempotencyKeySchema.safeParse(value);
  if (!parsed.success) {
    throw validationError([{ path: 'Idempotency-Key', issue: 'Must be a UUID' }]);
  }
  return parsed.data;
}
