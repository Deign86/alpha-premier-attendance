import type { Browser } from '@e2e-dev/web';
import { expect } from 'e2e';
import { newCard, test } from './support/people';

/** A card tap: the reader types the number and Enter, as a keyboard would. */
async function tapCard(browser: Browser, uid: string) {
  await browser.keyboard.type(uid);
  await browser.keyboard.press('Enter');
}

test('a card tap times the intern in, and shows them on the live view', async ({ app, screen, browser, register }) => {
  const intern = await register({ fullName: 'Tala Arrival' });

  await app.open('/');
  await screen.getByText('Tap your card on the reader').waitFor();
  await tapCard(browser, intern.rfidUid);
  await screen.getByTestId('kiosk-result-success').getByText('Timed in').waitFor();
  await expect(screen.getByRole('heading', 'Tala Arrival')).toBeVisible();

  await app.open('/attendance');
  await expect(screen.getByRole('row', /Tala Arrival/)).toBeVisible();
});

test('the second tap of the day times the intern out', async ({ app, screen, browser, register }) => {
  const intern = await register({ fullName: 'Dario Departure' });

  await app.open('/');
  await screen.getByText('Tap your card on the reader').waitFor();
  await tapCard(browser, intern.rfidUid);
  await screen.getByTestId('kiosk-result-success').getByText('Timed in').waitFor();

  // Opened again, so the kiosk's own guard against one tap read twice does not drop the second.
  await app.open('/');
  await screen.getByText('Tap your card on the reader').waitFor();
  await tapCard(browser, intern.rfidUid);

  const result = screen.getByTestId('kiosk-result-success');

  await expect(result.getByText('Timed out')).toBeVisible();
  await expect(result.getByRole('heading', 'Dario Departure')).toBeVisible();
});

test('a third tap of the day records nothing and says attendance is complete', async ({ app, screen, browser, register }) => {
  const intern = await register({ fullName: 'Tria Thrice' });

  for (const said of ['Timed in', 'Timed out']) {
    await app.open('/');
    await screen.getByText('Tap your card on the reader').waitFor();
    await tapCard(browser, intern.rfidUid);
    await screen.getByTestId('kiosk-result-success').getByText(said).waitFor();
  }

  await app.open('/');
  await screen.getByText('Tap your card on the reader').waitFor();
  await tapCard(browser, intern.rfidUid);

  // A time-out after office hours waits for HR, and the kiosk says that instead.
  await expect(screen.getByTestId('kiosk-result-error').getByRole('heading')).toHaveText(
    /^Attendance (is already complete for today|timed out after office hours and is pending manual correction)\.$/,
  );
});

test('a card typed by hand is recorded too', async ({ app, screen, register }) => {
  const intern = await register({ fullName: 'Manuel Entry' });

  await app.open('/');
  await screen.getByRole('button', 'Manual entry').tap();
  await screen.getByLabel('Manual card ID').fill(intern.rfidUid);
  await screen.getByRole('button', 'Record').tap();

  await expect(screen.getByTestId('kiosk-result-success').getByRole('heading', 'Manuel Entry')).toBeVisible();
});

test('an unknown card is refused, then set up from the kiosk', async ({ app, screen, browser }) => {
  const uid = newCard();

  await app.open('/');
  await screen.getByText('Tap your card on the reader').waitFor();
  await tapCard(browser, uid);
  await screen.getByRole('button', 'Set up this card').tap();

  const dialog = screen.getByRole('dialog', 'Associate RFID card');

  await dialog.getByLabel('Admin RFID card').fill('246810');
  await dialog.getByRole('button', 'Unlock setup').tap();
  await dialog.getByLabel('Setup card ID').fill(uid);
  await dialog.getByLabel('Setup card ID').press('Enter');
  await dialog.getByLabel('User ID').fill(`TEST-${uid}`);
  await dialog.getByLabel('Full name').fill('Nora Newcard');
  await dialog.getByRole('button', /^Save/).tap();

  await expect(dialog.getByText('Ready for the next card')).toBeVisible();
});

test('an admin card records attendance for an intern who forgot theirs', async ({ app, screen, browser, register }) => {
  const admin = await register({ fullName: 'Front desk card', cardType: 'ADMIN_ASSIST' });

  await register({ fullName: 'Felix Forgot' });
  await app.open('/');
  await screen.getByText('Tap your card on the reader').waitFor();
  await tapCard(browser, admin.rfidUid);

  const dialog = screen.getByRole('dialog', 'Assisted Attendance');

  await dialog.getByRole('button', /Felix Forgot/).tap();
  await dialog.getByRole('button', 'Confirm attendance').tap();

  await expect(screen.getByTestId('kiosk-result-success').getByRole('heading', 'Felix Forgot')).toBeVisible();
  await expect(screen.getByText('Assisted by Front Desk Card')).toBeVisible();
});

test('the bathroom key is taken with a tap and given back with the next', async ({ app, screen, browser, register }) => {
  const intern = await register({ fullName: 'Kara Keys', gender: 'FEMALE' });
  const key = screen.getByTestId('bathroom-kiosk-status-female');

  await app.open('/');
  await screen.getByRole('tab', /Bathroom Key Log/).tap();
  await key.getByText('AVAILABLE').waitFor();
  await tapCard(browser, intern.rfidUid);
  await screen.getByTestId('bathroom-kiosk-holder-female').getByText('Kara Keys').waitFor();

  await app.open('/');
  await screen.getByRole('tab', /Bathroom Key Log/).tap();
  await key.getByText('IN USE').waitFor();
  await tapCard(browser, intern.rfidUid);

  await expect(key).toHaveText('AVAILABLE');
  await expect(screen.getByTestId('kiosk-result-success')).toContainText('Female key returned');
});
