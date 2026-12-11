import { defineConfig, devices } from '@playwright/test';

const PORT = 3200;

/** Walks through the demo build (NEXT_PUBLIC_DEMO_MODE=true): `npm run test:e2e:demo`. */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'demo.spec.ts',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: { NEXT_PUBLIC_DEMO_MODE: 'true' },
  },
});
