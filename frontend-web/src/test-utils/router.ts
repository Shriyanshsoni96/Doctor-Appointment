import { vi } from 'vitest';

/** Shared next/navigation router mock (installed in vitest.setup.ts, reset after each test). */
export const routerMock = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
};
