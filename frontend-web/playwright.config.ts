import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;

/**
 * End-to-end tests run against a production build (`next build && next start`).
 * Locally: `npx playwright install chromium` once, then `npm run test:e2e -w @careloop/web`.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    // Placeholder public config: Amplify initialises, but tests never reach Cognito or the
    // API (requests to them are intercepted in the specs). No real endpoints, no secrets.
    env: {
      NEXT_PUBLIC_API_URL: 'https://api.e2e.invalid/dev',
      NEXT_PUBLIC_WS_URL: 'wss://ws.e2e.invalid/dev',
      NEXT_PUBLIC_AWS_REGION: 'ap-southeast-2',
      NEXT_PUBLIC_USER_POOL_ID: 'ap-southeast-2_E2eTest01',
      NEXT_PUBLIC_USER_POOL_CLIENT_ID: 'e2eclientid',
    },
  },
});
