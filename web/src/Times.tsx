import { useState } from 'react';
import type { AttendanceStatus } from '@rfid-attendance/shared';
import { formatDate, formatTime } from '../../client/src/format.ts';
import { useRecords } from './cloud.ts';
import { DayPicker, Freshness } from './parts.tsx';
import { today } from './records.ts';

// The kiosk's own words for a status (client/src/live-attendance.tsx).
const STATUS = {
  WORKING: 'Working',
  COMPLETED: 'Completed',
  MISSED: 'Missed',
  LATE_TIMEOUT: 'Late time-out',
} satisfies Record<AttendanceStatus, string>;

export function Times() {
  const [day, setDay] = useState(today);
  const [search, setSearch] = useState('');
  const { state, rows } = useRecords('att_attendance', 'attendance_date', day, day);

  const words = search.trim().toLowerCase();
  const shown = rows
    .filter((row) => [row.full_name, row.user_id, row.department ?? ''].some((text) => text.toLowerCase().includes(words)))
    .sort((a, b) => (a.time_in ?? '').localeCompare(b.time_in ?? '') || a.full_name.localeCompare(b.full_name));
  const count = (status: AttendanceStatus) => rows.filter((row) => row.status === status).length;

  return (
    <>
      <div className="title">
        <div><h1>Times</h1><p>{formatDate(day)}</p></div>
        <DayPicker day={day} onChange={setDay} />
      </div>
      <Freshness state={state} />
      {rows.length > 0 && (
        <div className="row">
          <ul className="counts" aria-label="The day at a glance">
            <li><strong>{rows.length}</strong> timed in</li>
            <li><strong>{count('WORKING')}</strong> working</li>
            <li><strong>{count('COMPLETED')}</strong> completed</li>
            {count('LATE_TIMEOUT') > 0 && <li><strong>{count('LATE_TIMEOUT')}</strong> late time-out</li>}
            {count('MISSED') > 0 && <li><strong>{count('MISSED')}</strong> missed</li>}
          </ul>
          <input type="search" aria-label="Search name, ID or department" placeholder="Search name, ID or department" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
      )}
      {shown.length > 0 ? (
        <table className="panel">
          <thead><tr><th>Intern</th><th>Department</th><th>Time in</th><th>Time out</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.attendance_id}>
                <td>
                  <strong>{row.full_name}</strong><small>{row.user_id}</small>
                  {row.recorded_by && <small>Recorded by {row.recorded_by}{row.recorded_reason ? `: ${row.recorded_reason}` : ''}</small>}
                </td>
                <td data-label="Department">{row.department || '—'}</td>
                <td data-label="Time in">{row.time_in ? formatTime(row.time_in) : '—'}</td>
                <td data-label="Time out">{row.time_out ? formatTime(row.time_out) : '—'}</td>
                <td data-label="Status"><span className={`dot is-${row.status.toLowerCase()}`}>{STATUS[row.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : state === 'ready' && <p className="panel empty">{rows.length ? `No one matches “${search.trim()}”.` : 'No one timed in on this day.'}</p>}
    </>
  );
}
