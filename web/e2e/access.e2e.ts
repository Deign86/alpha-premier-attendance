import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ADMIN, CEO, STAFF, account, attendance, emailsSent, emptyOffice, openAs, put, signIn } from './support/office.ts';

// Who gets in, and what the page asks of Firebase.

const DAY = '2026-11-02';

test.beforeEach(emptyOffice);

test('the CEO gets in without a tick, and stays signed in until signing out', async ({ app, screen, browser }) => {
  await openAs({ app, screen }, await account(CEO), 'Times');
  await expect(screen.getByText('Carmen Reyes')).toBeVisible();
  await browser.reload();
  await expect(screen.getByRole('heading', 'Times')).toBeVisible();
  await screen.getByRole('button', 'Sign out').tap();
  await expect(screen.getByRole('button', 'Sign in')).toBeVisible();
  await browser.reload();
  await expect(screen.getByRole('button', 'Sign in')).toBeVisible();
});

test('a member who is no attendance admin is told so, and gets in the moment the CEO ticks them', async ({ app, screen }) => {
  await attendance('101', DAY, 'Juan Dela Cruz');
  const hana = await account(STAFF);
  await app.open('/');
  await signIn(screen, hana);
  await expect(screen.getByRole('heading', 'Attendance isn’t open to this account')).toBeVisible();
  await expect(screen.getByText(new RegExp(`^${hana.email} is not an attendance admin`))).toBeVisible();
  await expect(screen.getByRole('link', 'Times')).toBeHidden();

  await put(`members/${hana.uid}`, ADMIN);
  await screen.getByLabel('Day', { exact: true }).fill(DAY);
  await expect(screen.getByText('Juan Dela Cruz')).toBeVisible();

  // The tick taken away closes the page while it is open.
  await put(`members/${hana.uid}`, STAFF);
  await expect(screen.getByRole('heading', 'Attendance isn’t open to this account')).toBeVisible();
  await expect(screen.getByText('Juan Dela Cruz')).toBeHidden();
});

test('an account that is not in Keystone, and a wrong password, open nothing', async ({ app, screen }) => {
  const stranger = await account();
  await app.open('/');
  await signIn(screen, { ...stranger, password: 'not the password' });
  await expect(screen.getByRole('alert')).toHaveText('That email and password do not match a Keystone account.');
  // A typed password is not kept past the try it was typed for.
  await expect(screen.getByRole('button', 'Sign in')).toBeDisabled();
  await signIn(screen, stranger);
  await expect(screen.getByRole('heading', 'Attendance isn’t open to this account')).toBeVisible();
});

test('a forgotten password is reset by email', async ({ app, screen }) => {
  const hana = await account(ADMIN);
  await app.open('/');
  await screen.getByLabel('Email').fill(hana.email);
  await screen.getByRole('button', 'Forgot password?').tap();
  await expect(screen.getByText(/a reset email is on its way/)).toBeVisible();
  expect(await emailsSent()).toEqual([`PASSWORD_RESET ${hana.email}`]);
});

test('an open page is offered a newer version, and never made to take it', async ({ app, screen, browser }) => {
  await browser.route('**/version.json', (route) => route.fulfill({ json: { build: 'abc1234' } }));
  await app.open('/');
  const notice = screen.getByText('A new version of Attendance is ready.');
  await expect(notice).toBeVisible({ timeout: 10_000 });
  await screen.getByRole('button', 'Later').tap();
  await expect(notice).toBeHidden();
  await browser.reload();
  await expect(notice).toBeVisible({ timeout: 10_000 });
  await browser.evaluate("void (document.documentElement.dataset.before = 'yes')");
  await screen.getByRole('button', 'Update and restart').tap();
  await expect.poll(() => browser.evaluate("document.documentElement.dataset.before ?? 'opened again'")).toBe('opened again');
});

test('the page is asked for afresh each time, and its named files are kept', async ({ app }) => {
  const page = await fetch(app.baseUrl);
  const file = /\/assets\/[^"]+\.js/.exec(await page.text())?.[0] ?? '';
  expect(page.headers.get('cache-control')).toBe('no-cache');
  expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
  expect((await fetch(new URL(file, app.baseUrl))).headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
});
