import { useEffect, useRef, useState } from 'react';
import { formatCutoffRange, formatDate, formatMonth } from '../../client/src/format.ts';
import { useRecords } from './cloud.ts';
import { Freshness } from './parts.tsx';
import { byCutoff, deductionDays, deductionLines, deductions, earningLines, earnings, payrollMonth, php, today } from './records.ts';
import type { Cutoff, Line, PayrollRow } from './records.ts';

export function Payroll() {
  const [month, setMonth] = useState(() => payrollMonth(today()));
  const [open, setOpen] = useState<string | null>(null);
  const { state, rows } = useRecords('att_payroll_cutoffs', 'cutoff_start', `${month}-01`, `${month}-31`);
  // Looked up in what is there now, so an open breakdown follows the kiosk and closes if its row is deleted.
  const breakdown = rows.find((row) => row.payroll_id === open);

  return (
    <>
      <div className="title">
        <div><h1>Payroll</h1><p>Cutoffs that start in {formatMonth(`${month}-01`)}</p></div>
        <input type="month" aria-label="Month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} />
      </div>
      <Freshness state={state} />
      {byCutoff(rows).map((cutoff) => <CutoffTable key={`${cutoff.start} ${cutoff.end}`} cutoff={cutoff} onOpen={setOpen} />)}
      {state === 'ready' && rows.length === 0 && <p className="panel empty">No payroll was made for this month.</p>}
      {breakdown && <Breakdown row={breakdown} onClose={() => setOpen(null)} />}
    </>
  );
}

function CutoffTable({ cutoff: { start, end, rows }, onOpen }: { cutoff: Cutoff; onOpen: (payrollId: string) => void }) {
  const range = formatCutoffRange(start, end);
  const drafts = rows.filter((row) => row.status !== 'FINALIZED').length;
  const net = rows.reduce((total, row) => total + row.net_pay_centavos, 0);
  return (
    <section className="cutoff" aria-label={range}>
      <div className="title">
        <h2>{range}</h2>
        <p>{rows.length} {rows.length === 1 ? 'intern' : 'interns'} · {drafts ? `${drafts} still draft` : 'all final'} · net pay <strong>{php(net)}</strong></p>
      </div>
      <table className="panel">
        <thead><tr><th>Intern</th><th>Paid days</th><th className="money">Earnings</th><th className="money">Deductions</th><th className="money">Net pay</th><th>Status</th><th><span className="unseen">Breakdown</span></th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.payroll_id}>
              <td><strong>{row.employee_name}</strong><small>{row.employee_id}</small></td>
              <td data-label="Paid days">{row.actual_working_days} of {row.standard_working_days}</td>
              <td data-label="Earnings" className="money">{php(earnings(row))}</td>
              <td data-label="Deductions" className="money">{php(deductions(row))}</td>
              <td data-label="Net pay" className="money"><strong>{php(row.net_pay_centavos)}</strong></td>
              <td data-label="Status"><Status row={row} /></td>
              <td><button type="button" className="button" aria-label={`Breakdown for ${row.employee_name}`} onClick={() => onOpen(row.payroll_id)}>Breakdown</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const Status = ({ row }: { row: PayrollRow }) =>
  row.status === 'FINALIZED' ? <span className="dot is-completed">Final</span> : <span className="dot is-working">Draft</span>;

function Breakdown({ row, onClose }: { row: PayrollRow; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const days = deductionDays(row);
  return (
    <dialog ref={dialog} aria-labelledby="breakdown" onClose={onClose}>
      <div className="title">
        <div>
          <h2 id="breakdown">{row.employee_name}</h2>
          <p>{formatCutoffRange(row.cutoff_start, row.cutoff_end)} · <Status row={row} /></p>
        </div>
        <button type="button" className="button" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <div className="halves">
        <Lines title="Earnings" lines={earningLines(row)} total={['Total earnings', earnings(row)]} />
        <Lines title="Deductions" lines={deductionLines(row)} total={['Total deductions', deductions(row)]} />
      </div>
      {row.manual_adjustment_centavos !== 0 && row.adjustment_reason && <p>Adjustment: {row.adjustment_reason}</p>}
      <p className="net">Net pay <strong>{php(row.net_pay_centavos)}</strong></p>
      {days.length > 0 && (
        <section>
          <h3>Day by day</h3>
          <ul className="days">
            {days.map((day) => (
              <li key={`${day.date} ${day.category}`}>
                <div><strong>{formatDate(day.date)}</strong> {day.label}<small>{day.details}</small></div>
                <span>{php(Math.round(day.amount * 100))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </dialog>
  );
}

/** The lines that are not zero, and their total. */
function Lines({ title, lines, total }: { title: string; lines: readonly Line[]; total: Line }) {
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <dl>
        {[...lines.filter(([, centavos]) => centavos !== 0), total].map(([label, centavos]) => (
          <div key={label}><dt>{label}</dt><dd>{php(centavos)}</dd></div>
        ))}
      </dl>
    </section>
  );
}
