import { test as base } from '@e2e-dev/web';
import { expect } from 'e2e';

/** The made-up code that opens Admin and card setup on the tests' own server. */
export const ADMIN_PIN = '246810';

export type Person = { userId: string; rfidUid: string; fullName: string; department: string };

let cards = 0;

/** A card number no other test uses: ten digits, as the office's readers send. */
export function newCard(): string {
  cards += 1;

  return `${String(process.pid).padStart(7, '0').slice(-7)}${String(cards).padStart(3, '0')}`;
}

type Registration = { fullName: string; gender?: 'MALE' | 'FEMALE'; cardType?: 'EMPLOYEE' | 'ADMIN_ASSIST' };

/** Registers made-up people through Admin's API, so a test starts on the screen it covers. */
export const test = base.extend<{ register: (who: Registration) => Promise<Person> }>({
  register: async ({ app }, use) => {
    const post = async <Body,>(path: string, body: Body, cookie = '') => {
      const response = await fetch(`${app.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify(body),
      });

      expect(response.status).toBe(200);

      return response;
    };

    await use(async ({ fullName, gender, cardType = 'EMPLOYEE' }) => {
      const unlocked = await post('/api/admin/unlock', { pin: ADMIN_PIN });
      const cookie = (unlocked.headers.get('set-cookie') ?? '').split(';')[0];
      const rfidUid = newCard();
      const person = { userId: `TEST-${rfidUid}`, rfidUid, fullName, department: 'IT' };

      await post('/api/admin/users', { ...person, gender, cardType, status: 'ACTIVE', employeeType: cardType === 'ADMIN_ASSIST' ? 'EMPLOYEE' : 'INTERN' }, cookie);

      return person;
    });
  },
});
