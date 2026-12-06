import { Logger } from '@aws-lambda-powertools/logger';

/**
 * Structured JSON logger (CloudWatch).
 * Logging rules (instructions.md §2.8): log IDs, routes, status codes and timings only.
 * Never log request bodies, tokens, emails, phone numbers, report titles, diagnoses or reasons.
 */
export const logger = new Logger({ serviceName: 'medicare' });
