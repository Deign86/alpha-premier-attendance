import { test } from '@e2e-dev/web';
import type { Browser } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ADMIN, account, attendance, emptyOffice, keyTaken, openAs, payroll } from './support/office.ts';

// What an attendance admin sees of the kiosk's records.

const DAY = '2026-11-02';
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

test.beforeEach(emptyOffice);

test('a day’s times are listed by time in, counted and searched', async ({ app, screen }) => {
  await attendance('102', DAY, 'Maria Santos', { department: 'Marketing', time_in: `${DAY}T00:30:00Z` });
  await attendance('101', DAY, 'Juan Dela Cruz', { time_out: `${DAY}T09:00:00Z`, status: 'COMPLETED' });
  await attendance('103', DAY, 'Pedro Ramos', { time_in: `${DAY}T01:00:00Z`, recorded_by: 'Hana Cruz', recorded_reason: 'Forgot the card' });
  await attendance('104', '2026-11-03', 'Ana Lim');
  await openAs({ app, screen }, await account(ADMIN), 'Times');
  await expect(screen.getByText('No one timed in on this day.')).toBeVisible();

  await screen.getByLabel('Day', { exact: true }).fill(DAY);
  const rows = screen.getByRole('row');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toHaveText(/Juan Dela Cruz.*8:05 AM.*5:00 PM.*Completed/);
  await expect(rows.nth(2)).toHaveText(/Maria Santos.*Marketing.*8:30 AM.*—.*Working/);
  await expect(rows.nth(3)).toHaveText(/Recorded by Hana Cruz: Forgot the card/);
  await expect(screen.getByLabel('The day at a glance')).toHaveText(/3 timed in.*2 working.*1 completed/);

  await screen.getByLabel('Search name, ID or department').fill('marketing');
  await expect(rows).toHaveCount(2);
  await screen.getByLabel('Search name, ID or department').fill('nobody');
  await expect(screen.getByText('No one matches “nobody”.')).toBeVisible();

  await screen.getByRole('button', 'Day after').tap();
  await screen.getByLabel('Search name, ID or department').fill('');
  await expect(screen.getByText('Ana Lim')).toBeVisible();
  await expect(screen.getByText('Maria Santos')).toBeHidden();
});

test('a tap on the kiosk shows on a page already open', async ({ app, screen }) => {
  await openAs({ app, screen }, await account(ADMIN), 'Times');
  await expect(screen.getByText('No one timed in on this day.')).toBeVisible();
  await attendance('101', TODAY, 'Juan Dela Cruz');
  await expect(screen.getByRole('row', /^Juan Dela Cruz/)).toHaveText(/Working/);
  await attendance('101', TODAY, 'Juan Dela Cruz', { time_out: `${TODAY}T09:00:00Z`, status: 'COMPLETED' });
  await expect(screen.getByRole('row', /^Juan Dela Cruz/)).toHaveText(/5:00 PM.*Completed/);
});

test('the bathroom key shows who has it now and who had it', async ({ app, screen }) => {
  await keyTaken('101', TODAY, 'Juan Dela Cruz');
  await keyTaken('102', TODAY, 'Maria Santos', { gender_key: 'FEMALE', time_out: `${TODAY}T01:00:00Z`, time_in: `${TODAY}T01:05:30Z`, duration_seconds: 330, status: 'RETURNED' });
  await openAs({ app, screen }, await account(ADMIN), 'Bathroom key');
  await expect(screen.getByRole('region', 'Male key', { exact: true })).toHaveText(/With Juan Dela Cruz since 10:00 AM/);
  await expect(screen.getByRole('region', 'Female key')).toHaveText(/In its place/);
  await expect(screen.getByRole('row', /^Juan Dela Cruz/)).toHaveText(/Male.*Still out/);
  await expect(screen.getByRole('row', /^Maria Santos/)).toHaveText(/Female.*9:00 AM.*9:05 AM.*5m 30s/);
  await screen.getByLabel('Day', { exact: true }).fill(DAY);
  await expect(screen.getByText('No one took a key on this day.')).toBeVisible();
});

test('a month’s payroll is listed by cutoff, with what was taken off and when', async ({ app, screen }) => {
  await payroll('101', 'Juan Dela Cruz');
  await payroll('102', 'Maria Santos', { manual_adjustment_centavos: -5000, adjustment_reason: 'Lost ID', gross_compensation_centavos: 95000, net_pay_centavos: 83750, status: 'DRAFT' });
  await payroll('103', 'Ana Lim', { cutoff_start: '2026-11-16', cutoff_end: '2026-11-30' });
  await payroll('104', 'Pedro Ramos', { cutoff_start: '2026-10-16', cutoff_end: '2026-10-31' });
  await openAs({ app, screen }, await account(ADMIN), 'Payroll');
  await screen.getByLabel('Month').fill('2026-11');
  await expect(screen.getByText('Pedro Ramos')).toBeHidden();
  await expect(screen.getByRole('region', 'Nov 16–30, 2026')).toHaveText(/1 intern · all final.*Ana Lim/);
  const first = screen.getByRole('region', 'Nov 1–15, 2026');
  await expect(first).toHaveText(/2 interns · 1 still draft · net pay PHP 1,725.00/);
  await expect(first.getByRole('row', /^Juan Dela Cruz/)).toHaveText(/9 of 10.*PHP 1,000.00.*PHP 112.50.*PHP 887.50.*Final/);
  // A negative adjustment is a deduction, so earnings less deductions are the net pay here too.
  await expect(first.getByRole('row', /^Maria Santos/)).toHaveText(/PHP 1,000.00.*PHP 162.50.*PHP 837.50.*Draft/);

  await screen.getByRole('button', 'Breakdown for Maria Santos').tap();
  const dialog = screen.getByRole('dialog', /^Maria Santos/);
  await expect(dialog.getByRole('region', 'Deductions')).toHaveText(/Absent.*PHP 100.00.*Late.*PHP 12.50.*Adjustment.*PHP 50.00.*Total deductions.*PHP 162.50/);
  await expect(dialog.getByText('Adjustment: Lost ID')).toBeVisible();
  await expect(dialog.getByText('Tue, Nov 3, 2026')).toBeVisible();
  await expect(dialog.getByText('1 hour late')).toBeVisible();
  await dialog.getByRole('button', 'Close').tap();
  await expect(dialog).toBeHidden();

  await screen.getByLabel('Month').fill('2026-09');
  await expect(screen.getByText('No payroll was made for this month.')).toBeVisible();
});

/** What is wider than the screen, or too small for a finger, by its words. */
const troubles = (browser: Browser) =>
  browser.evaluate(`(() => {
    const top = document.querySelector('dialog[open]') ?? document;
    const wide = document.documentElement.scrollWidth > innerWidth || (top.scrollWidth ?? 0) > innerWidth ? ['it scrolls sideways'] : [];
    const small = [...top.querySelectorAll('button, input, nav a')]
      .filter((el) => el.checkVisibility())
      .filter((el) => { const r = el.getBoundingClientRect(); return r.height < 43.5 || r.right > innerWidth + 0.5 || r.left < -0.5; })
      .map((el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim());
    return [...wide, ...small];
  })()`);

test('every screen fits a small phone: nothing scrolls sideways and every control takes a finger', async ({ app, screen, browser }) => {
  await browser.setViewport({ width: 320, height: 640 });
  const name = 'Maria Cristina Concepcion Dela Cruz-Villanueva';
  await attendance('101', TODAY, name);
  await keyTaken('101', TODAY, name);
  await payroll('101', name);
  await app.open('/');
  await expect(screen.getByRole('button', 'Sign in')).toBeVisible();
  expect(await troubles(browser), 'sign in').toEqual([]);
  await openAs({ app, screen }, await account(ADMIN), 'Times');
  await expect(screen.getByText(name)).toBeVisible();
  expect(await troubles(browser), 'times').toEqual([]);
  await screen.getByRole('link', 'Bathroom key').tap();
  await expect(screen.getByText('Still out')).toBeVisible();
  expect(await troubles(browser), 'bathroom key').toEqual([]);
  await screen.getByRole('link', 'Payroll').tap();
  await screen.getByLabel('Month').fill('2026-11');
  await expect(screen.getByText(name)).toBeVisible();
  expect(await troubles(browser), 'payroll').toEqual([]);
  await screen.getByRole('button', `Breakdown for ${name}`).tap();
  await expect(screen.getByText('Total earnings')).toBeVisible();
  expect(await troubles(browser), 'breakdown').toEqual([]);
});
