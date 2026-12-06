import { expect, test } from '@playwright/test';

test('home page renders and sends security headers', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['x-frame-options']).toBe('DENY');
  expect(response?.headers()['x-powered-by']).toBeUndefined();

  await expect(page.getByRole('heading', { level: 1, name: 'MEDICARE' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Supported roles' })).toBeVisible();
});
