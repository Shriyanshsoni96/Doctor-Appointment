import type { APIGatewayProxyEvent } from 'aws-lambda';
import type { ErrorDetail } from '@careloop/shared';
import type { z } from 'zod';
import { AppError, validationError } from '../lib/app-error.js';

/**
 * Input validation helpers. Every handler validates body, query and path
 * parameters with a zod schema from @careloop/shared before any business logic runs.
 */

export function zodIssuesToDetails(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)',
    issue: issue.message,
  }));
}

function validate<S extends z.ZodType>(schema: S, input: unknown, where: string): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw validationError(zodIssuesToDetails(result.error), `Invalid ${where}`);
  }
  return result.data;
}

/** Parses and validates a JSON body; enforces the body-size cap before parsing. */
export function parseJsonBody<S extends z.ZodType>(
  event: Pick<APIGatewayProxyEvent, 'body' | 'isBase64Encoded'>,
  schema: S,
  maxBytes: number,
): z.output<S> {
  if (event.body === null || event.body === '') {
    throw validationError([{ path: '(root)', issue: 'Request body is required' }]);
  }
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;

  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new AppError('PAYLOAD_TOO_LARGE', `Request body exceeds ${maxBytes} bytes`);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw validationError([{ path: '(root)', issue: 'Malformed JSON' }]);
  }
  return validate(schema, json, 'request body');
}

export function parseQuery<S extends z.ZodType>(
  event: Pick<APIGatewayProxyEvent, 'queryStringParameters'>,
  schema: S,
): z.output<S> {
  return validate(schema, event.queryStringParameters ?? {}, 'query parameters');
}

export function parsePathParams<S extends z.ZodType>(
  event: Pick<APIGatewayProxyEvent, 'pathParameters'>,
  schema: S,
): z.output<S> {
  return validate(schema, event.pathParameters ?? {}, 'path parameters');
}
