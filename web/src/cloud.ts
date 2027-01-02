import { useEffect, useState } from 'react';
import { FirebaseError, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getFirestore, onSnapshot, query, where } from 'firebase/firestore';
import type { AttendanceRow, BathroomRow, PayrollRow } from './records.ts';

// The records the kiosk keeps in Keystone's Firebase project (docs/shared-backend.md), read and never written. Who may
// read them is decided there, by firestore.rules in Deign86/apg-keystone (docs/adr/0112): the CEO, and whoever the CEO
// made an attendance admin. Nothing is kept on the computer but the sign-in.

const { VITE_FIREBASE_API_KEY: apiKey, VITE_FIREBASE_PROJECT_ID: projectId, VITE_FIREBASE_APP_ID: appId } = import.meta.env;

/** Whether this build was told which project to read. */
export const configured = Boolean(apiKey && projectId && appId);

const app = initializeApp({ apiKey, projectId, appId, authDomain: `${projectId}.firebaseapp.com` });
// Signed in until signing out, as in Keystone. No popup sign-in, so no Google frames.
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
const db = getFirestore(app);

if (import.meta.env.VITE_FIREBASE_EMULATORS) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8085);
}

const company = doc(db, 'keystone', 'apg');

export type Access =
  | { kind: 'checking' }
  | { kind: 'signed-out' }
  | { kind: 'refused'; email: string }
  | { kind: 'open'; name: string };

/** Who is signed in and whether the records open for them, kept up to date while the page is open. */
export function useAccess(): Access {
  const [user, setUser] = useState<User | null | undefined>();
  const [access, setAccess] = useState<Access>({ kind: 'checking' });

  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    setAccess({ kind: user === null ? 'signed-out' : 'checking' });
    if (!user) return;
    const refused: Access = { kind: 'refused', email: user.email ?? '' };
    return onSnapshot(
      doc(company, 'members', user.uid),
      (member) => {
        // Not on the server yet: nothing is known.
        if (member.metadata.fromCache && !member.exists()) return;
        const open = member.get('role') === 'owner' || member.get('attendanceAdmin') === true;
        setAccess(open ? { kind: 'open', name: String(member.get('name') ?? user.email ?? '') } : refused);
      },
      // An account that is no member of Keystone may not read even this.
      () => setAccess(refused),
    );
  }, [user]);

  return access;
}

export interface Records<Row> {
  state: 'loading' | 'ready' | 'offline' | 'failed';
  rows: Row[];
}

interface Lists {
  att_attendance: AttendanceRow;
  att_bathroom_log: BathroomRow;
  att_payroll_cutoffs: PayrollRow;
}

/** The rows of a list whose `field` is from `first` to `last`, kept up to date as the kiosk sends changes. */
export function useRecords<Name extends keyof Lists>(list: Name, field: keyof Lists[Name] & string, first: string, last: string): Records<Lists[Name]> {
  const asked = `${first} ${last}`;
  const [records, setRecords] = useState<Records<Lists[Name]> & { asked: string }>({ state: 'loading', rows: [], asked });

  useEffect(
    () =>
      onSnapshot(
        query(collection(company, list), where(field, '>=', first), where(field, '<=', last)),
        { includeMetadataChanges: true },
        (found) => {
          // SAFETY: the kiosk is the only writer of these lists, one document for each row of its table (records.ts).
          const rows = found.docs.map((row) => row.data() as Lists[Name]);
          setRecords({ state: found.metadata.fromCache ? 'offline' : 'ready', rows, asked });
        },
        () => setRecords({ state: 'failed', rows: [], asked }),
      ),
    [list, field, first, last, asked],
  );

  // What was read for the day before is never shown under this one.
  return records.asked === asked ? records : { state: 'loading', rows: [] };
}

const SENTENCES: readonly (readonly [code: string, sentence: string])[] = [
  ['auth/invalid-credential', 'That email and password do not match a Keystone account.'],
  // What Firebase says instead where its protection against guessing addresses is off.
  ['auth/wrong-password', 'That email and password do not match a Keystone account.'],
  ['auth/user-not-found', 'That email and password do not match a Keystone account.'],
  ['auth/invalid-email', 'That is not an email address.'],
  ['auth/user-disabled', 'This account was switched off. Ask the CEO.'],
  ['auth/too-many-requests', 'Too many tries. Wait a few minutes, then try again.'],
  ['auth/network-request-failed', 'No internet connection. Check it, then try again.'],
];

/** Does it, and answers with the sentence to show when it could not be done. */
async function problemOf(done: Promise<void>): Promise<string> {
  try {
    await done;
    return '';
  } catch (cause) {
    const code = cause instanceof FirebaseError ? cause.code : '';
    return SENTENCES.find(([known]) => known === code)?.[1] ?? 'Keystone could not be reached. Try again.';
  }
}

export const signInWith = (email: string, password: string) => problemOf(signInWithEmailAndPassword(auth, email.trim(), password).then(() => undefined));
export const sendReset = (email: string) => problemOf(sendPasswordResetEmail(auth, email.trim()));
export const leave = () => signOut(auth);
