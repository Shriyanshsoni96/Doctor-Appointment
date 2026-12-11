import { expect, test, type Page } from '@playwright/test';

const shot = (page: Page, name: string) =>
  process.env.DEMO_SHOTS
    ? page.screenshot({ path: `${process.env.DEMO_SHOTS}/${name}.png`, fullPage: true })
    : Promise.resolve();

async function signIn(page: Page, role: 'Patient' | 'Doctor' | 'Admin') {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: `${role} demo` }).click();
  await expect(page).toHaveURL(new RegExp(`/${role.toLowerCase()}$`));
}
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();

test('a visitor can register only as a patient', async ({ page }) => {
  // Next.js keeps the previous page hidden in the document, so look at visible fields only.
  const field = (label: string, options?: { exact: boolean }) =>
    page.getByLabel(label, options).filter({ visible: true });
  await page.goto('/sign-in');
  await shot(page, '02-sign-in');
  await page.getByRole('link', { name: 'Create a patient account' }).click();
  await field('Full name').fill('Neha Iyer');
  await field('Email').fill('neha@careloop.demo');
  await field('Password', { exact: true }).fill('Neha@12345');
  await field('Confirm password').fill('Neha@12345');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(
    page.getByText('No email is sent in demo mode.').filter({ visible: true }),
  ).toBeVisible();
  await shot(page, '22-register-code');
  await field('Confirmation code').fill('123456');
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
  await field('Email').fill('neha@careloop.demo');
  await field('Password', { exact: true }).fill('Neha@12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/patient$/);
  await expect(page.getByRole('heading', { name: 'Hello, Neha' })).toBeVisible();
});

test('a booking goes from patient to doctor and back', async ({ page, context }) => {
  const problems: string[] = [];
  context.on('page', (p) => p.on('pageerror', (e) => problems.push(e.message)));
  page.on('pageerror', (e) => problems.push(e.message));

  await page.goto('/');
  await shot(page, '01-home');
  await page.goto('/sign-in');
  await shot(page, '02-sign-in');
  await page.getByLabel('Email').fill('patient@careloop.demo');
  await page.getByLabel('Password', { exact: true }).fill('CareLoop@123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Riya' })).toBeVisible();
  await expect(
    page.getByText('Mild hypertension').or(page.getByText('Atopic eczema')),
  ).toBeVisible();
  await shot(page, '03-patient');

  // Upload a report.
  await nav(page, 'Reports');
  await page.getByLabel('Title').fill('Thyroid panel');
  await page.getByLabel('File', { exact: true }).setInputFiles({
    name: 't.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 x'),
  });
  await page.getByRole('button', { name: 'Upload report' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Thyroid panel' }).click();
  await download;
  await shot(page, '04-reports');

  // Book, fail a payment, then pay.
  await nav(page, 'Find a doctor');
  await expect(page.getByRole('link', { name: /Dr. Rohan Desai/ })).toBeVisible();
  await shot(page, '05-doctors');
  await page.getByLabel('Specialty').selectOption('Cardiology');
  await expect(page.getByRole('link', { name: /Dr. Rohan Desai/ })).toBeHidden();
  await page.getByRole('link', { name: /Dr. Asha Mehta/ }).click();
  await page.getByRole('group', { name: 'Day' }).getByRole('button').last().click();
  await page.getByRole('group', { name: 'Time' }).getByRole('button').first().click();
  await page.getByLabel('What is the visit about?').fill('Yearly heart check');
  await shot(page, '06-book');
  await page.getByRole('button', { name: 'Hold this time and pay' }).click();
  await page.getByRole('button', { name: 'Pay ₹900' }).click();
  await shot(page, '07-checkout');
  await page.getByRole('button', { name: 'Make it fail' }).click();
  await expect(page.getByText('Failed')).toBeVisible();
  await page.getByRole('button', { name: 'Pay ₹900' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Pay ₹900' }).click();
  await expect(page.getByText('Waiting for doctor').first()).toBeVisible();
  await page.getByLabel('Share a report').selectOption({ label: 'Thyroid panel' });
  await page.getByRole('button', { name: 'Share with doctor' }).click();
  await expect(page.getByRole('button', { name: 'Stop sharing' })).toBeVisible();
  await shot(page, '08-appointment');

  // The doctor, in a second tab, sees it, accepts, and prescribes.
  const doctor = await context.newPage();
  await signIn(doctor, 'Doctor');
  await shot(doctor, '09-doctor');
  await doctor.getByRole('link', { name: /Yearly heart check/ }).click();
  await doctor.getByRole('button', { name: 'Accept' }).click();
  await expect(doctor.getByText('Confirmed').first()).toBeVisible();
  await expect(doctor.getByText('Thyroid panel')).toBeVisible();
  await doctor.getByRole('button', { name: 'Write a prescription' }).click();
  await doctor.getByLabel('Diagnosis').fill('Healthy heart');
  await doctor.getByLabel('Name').fill('Vitamin D3');
  await doctor.getByLabel('Dosage').fill('1000 IU');
  await doctor.getByLabel('Frequency').fill('Once a day');
  await shot(doctor, '10-prescribe');
  await doctor.getByRole('button', { name: 'Save prescription' }).click();
  await expect(doctor.getByRole('article', { name: /Healthy heart/ })).toBeVisible();

  // The patient's tab updates by itself.
  await expect(page.getByRole('article', { name: /Healthy heart/ })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel appointment' }).click();
  await expect(page.getByText('Refund: ₹900')).toBeVisible();
  await shot(page, '11-cancel');
  await page.getByLabel('Reason', { exact: true }).fill('Travelling that week');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel appointment' }).click();
  await expect(page.getByText('₹900 (100 %)')).toBeVisible();
  for (const name of ['Appointments', 'Prescriptions', 'Payments']) {
    await nav(page, name);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await shot(page, `12-${name}`);
  }
  await page.getByRole('link', { name: /Notifications/ }).click();
  await expect(page.getByText('New prescription').first()).toBeVisible();
  await shot(page, '13-notifications');
  expect(problems).toEqual([]);
});

test('a doctor completes a visit and manages slots', async ({ page }) => {
  await signIn(page, 'Doctor');
  await page.getByRole('link', { name: /Chest tightness/ }).click();
  await page.getByRole('button', { name: 'Mark as completed' }).click();
  await expect(page.getByText('Completed').first()).toBeVisible();
  await nav(page, 'Schedule');
  await page.getByRole('button', { name: 'Open slots' }).click();
  await expect(page.getByText(/new slots opened/)).toBeVisible();
  await shot(page, '14-schedule');
  await page.getByLabel('Sunday').first().click();
  await page.getByRole('button', { name: 'Save weekly hours' }).click();
  await expect(page.getByText(/Weekly hours saved/)).toBeVisible();
  await nav(page, 'Public profile');
  await page.getByLabel('Fee (₹)').fill('950');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Your profile was saved.')).toBeVisible();
  await shot(page, '15-profile');
});

test('an admin sees figures, adds a doctor, disables a user and refunds', async ({ page }) => {
  await signIn(page, 'Admin');
  await expect(page.getByText('Appointments per day').first()).toBeVisible();
  await shot(page, '16-admin');
  await nav(page, 'Users');
  await page.getByRole('button', { name: 'Add a doctor' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Full name').fill('Dr. Anil Joshi');
  await dialog.getByLabel('Email').fill('anil@careloop.demo');
  await dialog.getByLabel('Qualifications').fill('MBBS, MD');
  await dialog.getByLabel('Years of experience').fill('6');
  await dialog.getByLabel('Fee (₹)').fill('650');
  await shot(page, '17-add-doctor');
  await dialog.getByRole('button', { name: 'Add doctor' }).click();
  await page.getByRole('link', { name: 'Dr. Anil Joshi' }).click();
  await page.getByRole('button', { name: 'Disable account' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disable account' }).click();
  await expect(page.getByRole('button', { name: 'Enable account' })).toBeVisible();
  await shot(page, '18-user');
  await nav(page, 'Payments');
  await page.getByRole('button', { name: 'Refund' }).first().click();
  await page.getByLabel('Reason', { exact: true }).fill('Goodwill');
  await page.getByRole('dialog').getByRole('button', { name: 'Refund' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await shot(page, '19-payments');
  await nav(page, 'Appointments');
  await expect(page.getByRole('table')).toBeVisible();
  await shot(page, '20-appointments');
  await nav(page, 'Audit log');
  await expect(page.getByText('Payment refunded').first()).toBeVisible();
  await shot(page, '21-audit');
});

test('a doctor the admin registers can sign in and be booked', async ({ page, context }) => {
  await signIn(page, 'Admin');
  await nav(page, 'Users');
  await page.getByRole('button', { name: 'Add a doctor' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Full name').fill('Dr. Sara Thomas');
  await dialog.getByLabel('Email').fill('sara@careloop.demo');
  await dialog.getByLabel('Qualifications').fill('MBBS, MD');
  await dialog.getByLabel('Years of experience').fill('9');
  await dialog.getByLabel('Fee (₹)').fill('700');
  await dialog.getByRole('button', { name: 'Add doctor' }).click();
  await expect(page.getByRole('link', { name: 'Dr. Sara Thomas' })).toBeVisible();

  const doctor = await context.newPage();
  await doctor.goto('/sign-in');
  await doctor.getByLabel('Email').fill('sara@careloop.demo');
  await doctor.getByLabel('Password', { exact: true }).fill('CareLoop@123');
  await doctor.getByRole('button', { name: 'Sign in' }).click();
  await expect(doctor.getByRole('heading', { name: 'Hello, Dr. Sara Thomas' })).toBeVisible();
  await nav(doctor, 'Schedule');
  for (const day of ['Monday', 'Wednesday']) {
    await doctor.getByRole('button', { name: `Add hours on ${day}` }).click();
  }
  await doctor.getByRole('button', { name: 'Save weekly hours' }).click();
  await expect(doctor.getByText(/Weekly hours saved/)).toBeVisible();
  await doctor.getByRole('button', { name: 'Open slots' }).click();
  await expect(doctor.getByText(/[1-9]\d* new slots opened/)).toBeVisible();

  const patient = await context.newPage();
  await signIn(patient, 'Patient');
  await nav(patient, 'Find a doctor');
  await patient.getByRole('link', { name: /Dr. Sara Thomas/ }).click();
  await patient.getByRole('group', { name: 'Day' }).getByRole('button').last().click();
  await patient.getByRole('group', { name: 'Time' }).getByRole('button').first().click();
  await patient.getByLabel('What is the visit about?').fill('First visit');
  await patient.getByRole('button', { name: 'Hold this time and pay' }).click();
  await patient.getByRole('button', { name: 'Pay ₹700' }).click();
  await patient.getByRole('dialog').getByRole('button', { name: 'Pay ₹700' }).click();
  await expect(patient.getByText('Waiting for doctor').first()).toBeVisible();

  await nav(doctor, 'Overview');
  await expect(doctor.getByRole('link', { name: /First visit/ })).toBeVisible();
  await shot(doctor, '23-new-doctor');

  // The admin sees the new booking on the doctor's page.
  await page.getByRole('link', { name: 'Dr. Sara Thomas' }).click();
  await expect(page.getByText('Appointments', { exact: true }).last().locator('+ p')).toHaveText(
    '1',
  );
  await shot(page, '24-admin-doctor');
});
