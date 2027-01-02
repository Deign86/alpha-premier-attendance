import type { AttendanceStatus, CutoffCalculationBreakdownData } from '@rfid-attendance/shared';

// The kiosk's rows as they are in Firebase: the columns of its database (src-tauri/db/migrations), one document a row
// (src-tauri/src/services/cloud_mirror.rs). Only the columns shown here are named.

/** att_attendance */
export interface AttendanceRow {
  attendance_id: string;
  attendance_date: string;
  user_id: string;
  full_name: string;
  department: string | null;
  time_in: string | null;
  time_out: string | null;
  status: AttendanceStatus;
  recorded_by?: string | null;
  recorded_reason?: string | null;
}

/** att_bathroom_log */
export interface BathroomRow {
  log_id: string;
  log_date: string;
  user_id: string;
  full_name: string;
  gender_key: 'MALE' | 'FEMALE';
  time_out: string;
  time_in: string | null;
  duration_seconds: number | null;
  status: 'OUT' | 'RETURNED';
}

/** att_payroll_cutoffs. TINs and bank account numbers are not in it: the kiosk keeps them apart. */
export interface PayrollRow {
  payroll_id: string;
  employee_id: string;
  employee_name: string;
  cutoff_start: string;
  cutoff_end: string;
  status: 'DRAFT' | 'FINALIZED';
  standard_working_days: number;
  actual_working_days: number;
  basic_pay_centavos: number;
  regular_holiday_pay_centavos: number;
  special_holiday_pay_centavos: number;
  incentives_allowance_centavos: number;
  special_allowance_centavos: number;
  overtime_pay_centavos: number;
  hra_centavos: number | null;
  late_deduction_centavos: number;
  half_day_deduction_centavos: number;
  absence_deduction_centavos: number;
  sss_centavos: number | null;
  phic_centavos: number | null;
  hdmf_centavos: number | null;
  salary_advance_centavos: number | null;
  manual_adjustment_centavos: number;
  adjustment_reason: string | null;
  gross_compensation_centavos: number;
  net_pay_centavos: number;
  calculation_breakdown: string;
}

/** What one line of a payslip is called, and its centavos. */
export type Line = readonly [label: string, centavos: number];

const sum = (lines: readonly Line[]) => lines.reduce((total, [, centavos]) => total + centavos, 0);

/** What was taken off, as the kiosk's Payroll lists it: a negative adjustment is a deduction, never lower earnings. */
export const deductionLines = (row: PayrollRow): Line[] => [
  ['Absent', row.absence_deduction_centavos],
  ['Late', row.late_deduction_centavos],
  ['Half-day or undertime', row.half_day_deduction_centavos],
  ['SSS', row.sss_centavos ?? 0],
  ['PhilHealth', row.phic_centavos ?? 0],
  ['Pag-IBIG', row.hdmf_centavos ?? 0],
  ['Salary advance', row.salary_advance_centavos ?? 0],
  ['Adjustment', Math.max(0, -row.manual_adjustment_centavos)],
];

export const deductions = (row: PayrollRow) => sum(deductionLines(row));

/** The stored gross, with a negative adjustment added back, since it is shown as a deduction. */
export const earnings = (row: PayrollRow) => row.gross_compensation_centavos + Math.max(0, -row.manual_adjustment_centavos);

export const earningLines = (row: PayrollRow): Line[] => [
  ['Basic pay', row.basic_pay_centavos],
  ['HRA', row.hra_centavos ?? 0],
  ['Regular holiday', row.regular_holiday_pay_centavos],
  ['Special holiday', row.special_holiday_pay_centavos],
  ['Incentives', row.incentives_allowance_centavos],
  ['Special allowance', row.special_allowance_centavos],
  ['Overtime', row.overtime_pay_centavos],
  ['Adjustment', Math.max(0, row.manual_adjustment_centavos)],
];

/** The days something was taken off, as the kiosk worked them out; none when it kept no day by day record. */
export function deductionDays(row: PayrollRow) {
  try {
    // SAFETY: the kiosk's payroll writes this column as JSON of this shape (src-tauri/src/commands/payroll.rs).
    const kept = JSON.parse(row.calculation_breakdown) as CutoffCalculationBreakdownData | null;
    return kept?.deductions ?? [];
  } catch {
    return [];
  }
}

export interface Cutoff {
  start: string;
  end: string;
  rows: PayrollRow[];
}

/** The rows by cutoff, newest first, and by name in each. */
export function byCutoff(rows: readonly PayrollRow[]): Cutoff[] {
  const cutoffs = new Map<string, Cutoff>();
  for (const row of [...rows].sort((a, b) => a.employee_name.localeCompare(b.employee_name))) {
    const key = `${row.cutoff_start} ${row.cutoff_end}`;
    const cutoff = cutoffs.get(key) ?? { start: row.cutoff_start, end: row.cutoff_end, rows: [] };
    cutoff.rows.push(row);
    cutoffs.set(key, cutoff);
  }
  return [...cutoffs.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([, cutoff]) => cutoff);
}

/** "PHP 1,234.50", as the kiosk writes it. */
export const php = (centavos: number) =>
  `PHP ${(centavos / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Today in the office, as 2026-11-02. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

/** The day before or after. */
export function dayFrom(day: string, by: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + by);
  return date.toISOString().slice(0, 10);
}

/** The month whose payroll was run last: this one from the 16th, until then the one before. */
export function payrollMonth(day: string): string {
  return Number(day.slice(8)) >= 16 ? day.slice(0, 7) : dayFrom(`${day.slice(0, 7)}-01`, -1).slice(0, 7);
}
