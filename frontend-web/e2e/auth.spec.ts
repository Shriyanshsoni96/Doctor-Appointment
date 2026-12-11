import { expect, test, type Page } from '@playwright/test';

/** Fail loudly if anything tries to reach Cognito or the API: these tests are offline. */
async function blockBackends(page: Page): Promise<string[]> {
  const attempted: string[] = [];
  await page.route(/cognito-idp|e2e\.invalid/, async (route) => {
    attempted.push(route.request().url());
    await route.abort();
  });
  return attempted;
}

for (const path of ['/patient', '/doctor', '/admin', '/account']) {
  test(`signed-out visitors to ${path} are sent to sign-in`, async ({ page }) => {
    const attempted = await blockBackends(page);
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(attempted).toEqual([]);
  });
}

test('sign-in validates input before any network call', async ({ page }) => {
  const attempted = await blockBackends(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('not-an-email');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Enter your password')).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');

  await page.getByRole('button', { name: 'Email code' }).click();
  await expect(page.getByRole('button', { name: 'Email me a code' })).toBeVisible();
  expect(attempted).toEqual([]);
});

test('sign-up enforces the password policy and matching passwords', async ({ page }) => {
  const attempted = await blockBackends(page);
  await page.goto('/sign-up');
  await page.getByLabel('Full name').fill('Riya Shah');
  await page.getByLabel('Email').fill('riya@example.com');
  await page.getByLabel('Password', { exact: true }).fill('weak');
  await page.getByLabel('Confirm password').fill('different');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('At least 8 characters')).toBeVisible();
  await expect(page.getByText('Passwords do not match')).toBeVisible();
  expect(attempted).toEqual([]);
});

test('forgot-password and sign-up are reachable from sign-in', async ({ page }) => {
  await blockBackends(page);
  await page.goto('/sign-in');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to sign in' }).click();
  await page.getByRole('link', { name: 'Create a patient account' }).click();
  await expect(page.getByRole('heading', { name: 'Create your patient account' })).toBeVisible();
});
