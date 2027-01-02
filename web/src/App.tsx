import { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import logo from '../../client/src/assets/branding/logo-phoenix.png';
import { BathroomKey } from './BathroomKey.tsx';
import { configured, leave, useAccess } from './cloud.ts';
import type { Access } from './cloud.ts';
import { Payroll } from './Payroll.tsx';
import { SignIn } from './SignIn.tsx';
import { Times } from './Times.tsx';
import { NewerVersion } from './update.tsx';

const SCREENS = [
  { hash: '#times', label: 'Times', Screen: Times },
  { hash: '#bathroom', label: 'Bathroom key', Screen: BathroomKey },
  { hash: '#payroll', label: 'Payroll', Screen: Payroll },
] as const;

/** The screen the address names, so a reload or a saved link opens it again. */
function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const moved = () => setHash(location.hash);
    addEventListener('hashchange', moved);
    return () => removeEventListener('hashchange', moved);
  }, []);
  return hash;
}

export function App() {
  return (
    <>
      <Page />
      <NewerVersion />
    </>
  );
}

function Page() {
  const access = useAccess();
  const hash = useHash();
  const { hash: shown, Screen } = SCREENS.find((screen) => screen.hash === hash) ?? SCREENS[0];

  if (access.kind !== 'open') return <main className="alone"><img src={logo} alt="" width="56" /><Door access={access} /></main>;
  return (
    <>
      <header className="top">
        <div className="brand"><img src={logo} alt="" width="36" /><span>ALPHA PREMIER</span></div>
        <nav aria-label="Screens">
          {SCREENS.map(({ hash: to, label }) => <a key={to} href={to} aria-current={to === shown ? 'page' : undefined}>{label}</a>)}
        </nav>
        <div className="who">
          <span>{access.name}</span>
          <button type="button" className="button" onClick={() => void leave()}><LogOut size={16} aria-hidden="true" /> Sign out</button>
        </div>
      </header>
      <main className="page"><Screen /></main>
    </>
  );
}

function Door({ access }: { access: Exclude<Access, { kind: 'open' }> }) {
  if (!configured) return <p className="panel card" role="alert">This copy of Attendance was built without its Firebase project (web/README.md, "Publishing").</p>;
  if (access.kind === 'signed-out') return <SignIn />;
  if (access.kind === 'checking') return <p role="status">Checking your account…</p>;
  return (
    <section className="panel card">
      <h1>Attendance isn’t open to this account</h1>
      <p>{access.email} is not an attendance admin. The CEO can make you one in Keystone, under User Accounts. This page then opens by itself.</p>
      <button type="button" className="button" onClick={() => void leave()}><LogOut size={16} aria-hidden="true" /> Sign out</button>
    </section>
  );
}
