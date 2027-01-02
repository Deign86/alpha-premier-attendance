import { randomUUID } from 'node:crypto';
import { expect } from 'e2e';
import type { Screen } from 'e2e';
import type { WebApp } from '@e2e-dev/web';

// Keystone's Firebase as the kiosk fills it, in the emulators `firebase emulators:exec` started (npm run test:e2e).
// Everything here goes in as the emulator's admin, past the rules, and every person is made up.

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run npm run test:e2e, which starts the Firebase emulators.`);
  return value;
};
const PROJECT = env('GCLOUD_PROJECT');
if (!PROJECT.startsWith('demo-')) throw new Error(`These tests run only against a demo project, not ${PROJECT}.`);
const AUTH = `http://${env('FIREBASE_AUTH_EMULATOR_HOST')}`;
const DOCUMENTS = `http://${env('FIRESTORE_EMULATOR_HOST')}/v1/projects/${PROJECT}/databases/(default)/documents`;

async function call(url: string, method: string, body?: string): Promise<Response> {
  const answer = await fetch(url, { method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body });
  if (!answer.ok) throw new Error(`${method} ${url} answered ${answer.status}: ${await answer.text()}`);
  return answer;
}

/** No accounts and no records, as each test starts. */
export async function emptyOffice() {
  await call(`${DOCUMENTS.replace('/v1/', '/emulator/v1/')}`, 'DELETE');
  await call(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, 'DELETE');
}

type Column = string | number | boolean | null;
type Row = { readonly [column: string]: Column };

const field = (value: Column) => {
  if (value === null) return { nullValue: null };
  if (value === true || value === false) return { booleanValue: value };
  return Number.isInteger(value) ? { integerValue: String(value) } : { stringValue: String(value) };
};

/** Writes a document under keystone/apg, as the kiosk does a row, or the CEO a member. */
export const put = (path: string, row: Row) =>
  call(`${DOCUMENTS}/keystone/apg/${path}`, 'PATCH', JSON.stringify({ fields: Object.fromEntries(Object.entries(row).map(([name, value]) => [name, field(value)])) }));

export interface Account {
  uid: string;
  email: string;
  password: string;
}

/** A Keystone account; with a member document, the CEO has made it a member. */
export async function account(member?: Row): Promise<Account> {
  const email = `person-${randomUUID().slice(0, 8)}@attendance.test`;
  const password = randomUUID();
  const answer = await call(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, 'POST', JSON.stringify({ email, password, returnSecureToken: true }));
  // SAFETY: a signUp that succeeded (call() throws otherwise) answers with the new account's id.
  const { localId: uid } = (await answer.json()) as { localId: string };
  if (member) await put(`members/${uid}`, member);
  return { uid, email, password };
}

export const CEO = { role: 'owner', name: 'Carmen Reyes' };
export const STAFF = { role: 'staff', name: 'Hana Cruz' };
export const ADMIN = { ...STAFF, attendanceAdmin: true };

/** The emails asked for, such as a password reset. */
export async function emailsSent(): Promise<string[]> {
  const answer = await call(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`, 'GET');
  // SAFETY: the Auth emulator's own list of the codes it would have emailed.
  const { oobCodes } = (await answer.json()) as { oobCodes: { email: string; requestType: string }[] };
  return oobCodes.map((code) => `${code.requestType} ${code.email}`);
}

export const attendance = (id: string, day: string, name: string, more: Row = {}) =>
  put(`att_attendance/${id}`, {
    attendance_id: id, attendance_date: day, user_id: `APG-2026-${id}`, rfid_uid: `CARD${id}`, full_name: name, department: 'IT', time_in: `${day}T00:05:00Z`, time_out: null,
    status: 'WORKING', source: 'RFID', notes: '', ...more,
  });

export const keyTaken = (id: string, day: string, name: string, more: Row = {}) =>
  put(`att_bathroom_log/${id}`, {
    log_id: id, log_date: day, user_id: `APG-2026-${id}`, full_name: name, department: 'IT', gender_key: 'MALE', time_out: `${day}T02:00:00Z`, time_in: null,
    duration_seconds: null, status: 'OUT', notes: '', ...more,
  });

/** Ten days of basic pay, one of them late by an hour and one missed, at a made-up rate. */
export const payroll = (id: string, name: string, more: Row = {}) =>
  put(`att_payroll_cutoffs/${id}`, {
    payroll_id: id, employee_id: `APG-2026-${id}`, employee_name: name, cutoff_start: '2026-11-01', cutoff_end: '2026-11-15', status: 'FINALIZED',
    standard_working_days: 10, actual_working_days: 9, basic_pay_centavos: 100000, regular_holiday_pay_centavos: 0, special_holiday_pay_centavos: 0,
    incentives_allowance_centavos: 0, special_allowance_centavos: 0, overtime_pay_centavos: 0, hra_centavos: 0, late_deduction_centavos: 1250,
    half_day_deduction_centavos: 0, absence_deduction_centavos: 10000, sss_centavos: 0, phic_centavos: 0, hdmf_centavos: 0, salary_advance_centavos: 0,
    manual_adjustment_centavos: 0, adjustment_reason: null, gross_compensation_centavos: 100000, net_pay_centavos: 88750,
    calculation_breakdown: JSON.stringify({
      deductions: [
        { date: '2026-11-03', category: 'LATE', label: 'Late', details: '1 hour late', amount: 12.5 },
        { date: '2026-11-05', category: 'ABSENCE', label: 'Absent', details: 'No time in', amount: 100 },
      ],
    }),
    ...more,
  });

export async function signIn(screen: Screen, { email, password }: Account) {
  await screen.getByLabel('Email').fill(email);
  await screen.getByLabel('Password').fill(password);
  await screen.getByRole('button', 'Sign in').tap();
}

/** Opens the page signed in as an attendance admin, on one of its screens. */
export async function openAs({ app, screen }: { app: WebApp; screen: Screen }, who: Account, screenName: 'Times' | 'Bathroom key' | 'Payroll') {
  await app.open('/');
  await signIn(screen, who);
  await screen.getByRole('link', screenName).tap();
  await expect(screen.getByRole('heading', screenName, { exact: true })).toBeVisible();
}
