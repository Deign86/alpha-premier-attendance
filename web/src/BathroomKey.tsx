import { useState } from 'react';
import { formatDate, formatDuration, formatTime } from '../../client/src/format.ts';
import { useRecords } from './cloud.ts';
import { DayPicker, Freshness } from './parts.tsx';
import { today } from './records.ts';

const KEYS = [['MALE', 'Male key'], ['FEMALE', 'Female key']] as const;

export function BathroomKey() {
  const [day, setDay] = useState(today);
  const { state, rows } = useRecords('att_bathroom_log', 'log_date', day, day);
  const shown = [...rows].sort((a, b) => b.time_out.localeCompare(a.time_out));

  return (
    <>
      <div className="title">
        <div><h1>Bathroom key</h1><p>{formatDate(day)}</p></div>
        <DayPicker day={day} onChange={setDay} />
      </div>
      <Freshness state={state} />
      {day === today() && (state === 'ready' || rows.length > 0) && (
        <div className="keys">
          {KEYS.map(([key, label]) => {
            const out = rows.find((row) => row.gender_key === key && row.status === 'OUT');
            return (
              <section key={key} className="panel" aria-label={label}>
                <h2>{label}</h2>
                <p><span className={`dot is-${out ? 'working' : 'completed'}`}>{out ? `With ${out.full_name} since ${formatTime(out.time_out)}` : 'In its place'}</span></p>
              </section>
            );
          })}
        </div>
      )}
      {shown.length > 0 ? (
        <table className="panel">
          <thead><tr><th>Intern</th><th>Key</th><th>Taken</th><th>Returned</th><th>How long</th></tr></thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.log_id}>
                <td><strong>{row.full_name}</strong><small>{row.user_id}</small></td>
                <td data-label="Key">{row.gender_key === 'MALE' ? 'Male' : 'Female'}</td>
                <td data-label="Taken">{formatTime(row.time_out)}</td>
                <td data-label="Returned">{row.time_in ? formatTime(row.time_in) : <span className="dot is-working">Still out</span>}</td>
                <td data-label="How long">{row.duration_seconds === null ? '—' : formatDuration(row.duration_seconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : state === 'ready' && <p className="panel empty">No one took a key on this day.</p>}
    </>
  );
}
