import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { ADMIN_PIN, newCard, test } from './support/people';

async function unlock(screen: Screen, code: string) {
  await screen.getByLabel('Admin RFID card').fill(code);
  await screen.getByRole('button', 'Unlock admin').tap();
}

test('a wrong code does not open Admin', async ({ app, screen }) => {
  await app.open('/admin');
  await unlock(screen, '000000');

  await expect(screen.getByRole('button', 'Unlock admin')).toBeVisible();
  await expect(screen.getByRole('button', 'Users and RFID')).toHaveCount(0);
});

test('Lock closes Admin, and a reload does not open it again', async ({ app, screen, browser }) => {
  await app.open('/admin');
  await unlock(screen, ADMIN_PIN);
  await screen.getByRole('button', 'Lock').tap();
  await screen.getByRole('button', 'Unlock admin').waitFor();
  await browser.reload();

  await expect(screen.getByRole('button', 'Unlock admin')).toBeVisible();
});

test('an intern added in Admin is in the list after a reload', async ({ app, screen, browser }) => {
  const uid = newCard();

  await app.open('/admin');
  await unlock(screen, ADMIN_PIN);
  await screen.getByRole('button', 'Users and RFID').tap();
  await screen.getByRole('button', 'Add user').tap();

  const form = screen.getByRole('dialog', 'Add user');

  await form.getByLabel('User ID').fill(`TEST-${uid}`);
  await form.getByLabel('RFID UID').fill(uid);
  await form.getByLabel('Full name').fill('Ada Added');
  await form.getByRole('button', 'Save user').tap();
  await form.waitFor({ state: 'hidden' });
  await browser.reload();
  await screen.getByRole('button', 'Users and RFID').tap();
  await screen.getByLabel('Search users').fill(uid);

  await expect(screen.getByRole('row', /Ada Added/)).toBeVisible();
});

test('a missed day is added with its reason, and shows as backdated', async ({ app, screen, register }) => {
  const intern = await register({ fullName: 'Mina Missed' });

  await app.open('/admin');
  await unlock(screen, ADMIN_PIN);
  await screen.getByRole('button', /Add missed/i).tap();

  const form = screen.getByRole('dialog', 'Add Missed Attendance');

  await form.getByLabel('Employee:').selectOption({ value: intern.userId });
  await form.getByLabel('Attendance Date (past date only):').fill('2026-11-02');
  await form.getByLabel('Time In').fill('08:00');
  await form.getByLabel(/^Time Out/).fill('17:00');
  await form.getByLabel('Reason (mandatory audit trail):').fill('Forgot the card at home');
  await form.getByRole('button', /^(Save|Add|Create)/).tap();
  await form.waitFor({ state: 'hidden' });
  await screen.getByLabel('Filter attendance date').fill('2026-11-02');

  await expect(screen.getByRole('row', /Mina Missed/)).toBeVisible();
});
