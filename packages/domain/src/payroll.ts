import { daysInMonth } from './dates';

/**
 * Salary calculation ported from live calculateSalaryComponents (attendanceAnalytics.helper.js).
 * Live works in rupees with floats and rounds gross and net to whole rupees (Math.round, half up).
 * Here every input is integer paise and the arithmetic is exact (BigInt over a common denominator),
 * so gross and net equal the live figures, held as paise (multiples of 100).
 */

/** Live statuses: Present, Absent, Leave, Half Day, Late. */
export const ATTENDANCE_STATUSES = ['present', 'absent', 'leave', 'half_day', 'late'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface AttendanceStats {
  present: number; // includes late (late counts as present)
  late: number;
  halfDay: number;
  leave: number; // approved leave days marked in attendance
  absent: number;
  overtimeHours: number;
}

export interface PayrollConfigInput {
  overtimeRatePaise: number; // per hour
  latePenaltyPaise: number; // per late mark
  taxPercent: number; // up to 2 decimals
}

export interface SalaryComponents {
  perDayPaise: number;
  perHourPaise: number;
  earnedRegularPaise: number;
  overtimePaise: number;
  latePenaltyPaise: number;
  absentDeductionPaise: number; // shown on the slip; not subtracted (earned pay already excludes absent days)
  halfDayDeductionPaise: number; // shown on the slip; not subtracted
  taxPaise: number;
  grossPaise: number; // whole rupees, as live
  netPaise: number; // whole rupees, never below zero, as live
  payableDays: number;
  totalHoursWorked: number;
}

/** Live attendance tally: Late also counts as Present. */
export function tallyAttendance(rows: { status: string; overtimeHours?: number | null }[]): AttendanceStats & { attendanceDays: number } {
  const s = { present: 0, late: 0, halfDay: 0, leave: 0, absent: 0, overtimeHours: 0, attendanceDays: rows.length };
  for (const r of rows) {
    if (r.status === 'present') s.present++;
    else if (r.status === 'absent') s.absent++;
    else if (r.status === 'leave') s.leave++;
    else if (r.status === 'half_day') s.halfDay++;
    else if (r.status === 'late') {
      s.late++;
      s.present++;
    }
    if (r.overtimeHours) s.overtimeHours = Math.round((s.overtimeHours + Number(r.overtimeHours)) * 100) / 100;
  }
  return s;
}

/** floor(a / b) for BigInt, b > 0 */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n ? q - 1n : q;
}
/** Math.round(a / b) as JS does it (half towards +infinity), b > 0 */
function roundDiv(a: bigint, b: bigint): bigint {
  return floorDiv(2n * a + b, 2n * b);
}

export function calculateSalary(
  basicSalaryPaise: number,
  stats: AttendanceStats,
  config: PayrollConfigInput,
  month: number,
  year: number,
): SalaryComponents {
  const D = BigInt(daysInMonth(year, month));
  const basic = BigInt(Math.round(basicSalaryPaise));
  const payable2 = BigInt(Math.round((stats.present + stats.leave + stats.halfDay * 0.5) * 2)); // half days -> integers
  const otHundredths = BigInt(Math.round(stats.overtimeHours * 100));
  const rate = BigInt(Math.round(config.overtimeRatePaise));
  const taxBp = BigInt(Math.round((config.taxPercent || 0) * 100)); // basis points
  const late = BigInt(stats.late) * BigInt(Math.round(config.latePenaltyPaise));

  // Everything over the common denominator Q = 2D * 100 * 10000 (paise units)
  const Q = 2n * D * 100n * 10000n;
  const earnedQ = payable2 * basic * 100n * 10000n; // payable * basic / D
  const overtimeQ = otHundredths * rate * 2n * D * 10000n; // hours * rate
  const grossRawQ = earnedQ + overtimeQ;
  const taxQ = (grossRawQ * taxBp) / 10000n; // exact: grossRawQ carries the 10000 factor
  const netRawQ = grossRawQ - late * Q - taxQ;

  const toPaise = (xQ: bigint) => Number(roundDiv(xQ, Q));
  const toRupeePaise = (xQ: bigint) => Number(roundDiv(xQ, Q * 100n)) * 100;

  const net = toRupeePaise(netRawQ);
  return {
    perDayPaise: Number(roundDiv(basic, D)),
    perHourPaise: Number(roundDiv(basic, D * 8n)),
    earnedRegularPaise: toPaise(earnedQ),
    overtimePaise: toPaise(overtimeQ),
    latePenaltyPaise: Number(late),
    absentDeductionPaise: Number(roundDiv(BigInt(stats.absent) * basic, D)),
    halfDayDeductionPaise: Number(roundDiv(BigInt(stats.halfDay) * basic, 2n * D)),
    taxPaise: toPaise(taxQ),
    grossPaise: toRupeePaise(grossRawQ),
    netPaise: Math.max(0, net),
    payableDays: Number(payable2) / 2,
    totalHoursWorked: stats.present * 8 + stats.halfDay * 4,
  };
}

/** Live payment status for a salary: unpaid, partial or paid. */
export function salaryPaymentStatus(netPaise: number, paidPaise: number): 'unpaid' | 'partial' | 'paid' {
  const remaining = Math.max(0, netPaise - paidPaise);
  if (paidPaise > 0 && remaining > 0) return 'partial';
  if (remaining <= 0 && paidPaise > 0) return 'paid';
  return 'unpaid';
}

/** Live leave length: calendar days, both ends included. */
export function leaveDays(startDate: string, endDate: string): number {
  const ms = Math.abs(Date.parse(endDate + 'T00:00:00Z') - Date.parse(startDate + 'T00:00:00Z'));
  return Math.ceil(ms / 86_400_000) + 1;
}
