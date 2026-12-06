import { createHandler } from '../middleware/handler.js';

/**
 * GET /health — public liveness check (API_SPEC §4.0).
 * Reference example of a Lambda entry point: no business logic in handlers.
 */
export const handler = createHandler({
  access: 'public',
  handle: ({ config, clock }) =>
    Promise.resolve({
      data: { status: 'ok', version: config.appVersion, time: clock.now().toISOString() },
    }),
});
