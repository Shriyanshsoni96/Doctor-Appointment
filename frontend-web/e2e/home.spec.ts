import { expect, test } from '@playwright/test';

test('home page renders and sends security headers (incl. CSP)', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  const headers = response?.headers() ?? {};
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-powered-by']).toBeUndefined();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['content-security-policy']).toContain(
    "connect-src 'self' https://api.e2e.invalid wss://ws.e2e.invalid https://cognito-idp.ap-southeast-2.amazonaws.com",
  );
  expect(headers['content-security-policy']).not.toContain('unsafe-eval');

  await expect(page.getByRole('heading', { level: 1, name: 'CareLoop' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Supported roles' })).toBeVisible();
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});
