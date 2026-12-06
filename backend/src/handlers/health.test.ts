import { describe, expect, it } from 'vitest';
import { apiEvent, lambdaContext } from '../../test-utils/events.js';
import { handler } from './health.js';

describe('GET /health', () => {
  it('is public and reports status, version and time', async () => {
    const result = await handler(apiEvent({ resource: '/health', path: '/health' }), lambdaContext);
    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body) as {
      data: { status: string; version: string; time: string };
    };
    expect(body.data.status).toBe('ok');
    expect(body.data.version).toBe('0.1.0');
    expect(new Date(body.data.time).toString()).not.toBe('Invalid Date');
  });
});
