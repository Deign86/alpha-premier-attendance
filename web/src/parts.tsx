import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Records } from './cloud.ts';
import { dayFrom, today } from './records.ts';

export function DayPicker({ day, onChange }: { day: string; onChange: (day: string) => void }) {
  return (
    <div className="row tight">
      <button type="button" className="button icon" aria-label="Day before" onClick={() => onChange(dayFrom(day, -1))}><ChevronLeft size={16} aria-hidden="true" /></button>
      {/* A cleared date keeps the day that was shown. */}
      <input type="date" aria-label="Day" value={day} max={today()} onChange={(event) => event.target.value && onChange(event.target.value)} />
      <button type="button" className="button icon" aria-label="Day after" disabled={day >= today()} onClick={() => onChange(dayFrom(day, 1))}><ChevronRight size={16} aria-hidden="true" /></button>
      {day !== today() && <button type="button" className="button" onClick={() => onChange(today())}>Today</button>}
    </div>
  );
}

const SENTENCES = {
  loading: 'Loading…',
  ready: 'Live. The kiosk sends its changes every two minutes.',
  offline: 'Not connected. This may be out of date, and updates once you are back online.',
  failed: 'The records could not be read. Reload the page to try again.',
} satisfies Record<Records<never>['state'], string>;

export function Freshness({ state }: { state: Records<never>['state'] }) {
  return <p className={`fresh is-${state}`} role="status">{SENTENCES[state]}</p>;
}
