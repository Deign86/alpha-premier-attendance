import { useEffect, useState } from 'react';

// A newer version of this page. Each one published has its name in version.json (vite.config.ts). A page left open since
// before is offered the new one, never made to take it.

const FOUR_HOURS = 4 * 60 * 60 * 1000;

export function NewerVersion() {
  const [published, setPublished] = useState(__BUILD__);
  const [later, setLater] = useState('');

  useEffect(() => {
    const look = async () => {
      try {
        const answer = await fetch('/version.json', { cache: 'no-store' });
        if (!answer.ok) return;
        // SAFETY: version.json is written by this page's own build (vite.config.ts); anything else has no build name.
        const { build } = (await answer.json()) as { build?: string };
        if (build) setPublished(build);
      } catch {
        // No network, or not an answer of ours: the next look asks again.
      }
    };
    const first = setTimeout(look, 4_000);
    const every = setInterval(look, FOUR_HOURS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, []);

  if (published === __BUILD__ || published === later) return null;
  return (
    <aside className="panel update" role="status">
      <p>A new version of Attendance is ready.</p>
      <div className="row">
        <button type="button" className="button" onClick={() => setLater(published)}>Later</button>
        <button type="button" className="button primary" onClick={() => location.reload()}>Update and restart</button>
      </div>
    </aside>
  );
}
