import { useState } from 'react';
import type { FormEvent } from 'react';
import { LockKeyhole } from 'lucide-react';
import { sendReset, signInWith } from './cloud.ts';

/** Signs in with the person's own Keystone account, as on the kiosk (client/src/account-sign-in.tsx). */
export function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(false);

  const attempt = async (ask: () => Promise<string>) => {
    setBusy(true);
    setSent(false);
    setProblem('');
    const answer = await ask();
    setBusy(false);
    setProblem(answer);
    return !answer;
  };
  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    await attempt(() => signInWith(email, password));
    setPassword('');
  };

  return (
    <form className="panel card" aria-label="Sign in" onSubmit={signIn}>
      <h1>Attendance</h1>
      <p>Sign in with your Keystone email and password. Attendance opens for the CEO and the attendance admins the CEO names in Keystone.</p>
      <label>
        Email
        <input type="email" autoComplete="username" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <label>
        Password
        <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button type="submit" className="button primary" disabled={busy || !email.trim() || !password}>
        <LockKeyhole size={16} aria-hidden="true" /> Sign in
      </button>
      <button type="button" className="button quiet" disabled={busy || !email.trim()} onClick={async () => setSent(await attempt(() => sendReset(email)))}>
        Forgot password?
      </button>
      {sent && <p className="good" role="status">If that address has a Keystone account, a reset email is on its way. Choose a new password, then sign in here.</p>}
    </form>
  );
}
