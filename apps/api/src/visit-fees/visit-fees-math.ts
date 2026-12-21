/** Pure visit-fee till maths. Amounts are whole taka. */

export const INCOME_PERIODS = ["day", "week", "month", "year"] as const;
export type IncomePeriod = (typeof INCOME_PERIODS)[number];

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isoDay(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = ISO_DAY.exec(raw.trim());
  if (!m) return null;
  const d = new Date(`${m[0]}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === m[0] ? m[0] : null;
}

export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function asDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

export function isoFromDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function changeDue(feeBdt: number, tenderedBdt: number): number {
  return tenderedBdt - feeBdt;
}

export function assertCollection(feeBdt: number, tenderedBdt: number): { feeBdt: number; tenderedBdt: number; changeBdt: number } {
  if (!Number.isInteger(feeBdt) || feeBdt < 0) {
    throw new Error("Visit fee must be a whole taka amount of 0 or more");
  }
  if (!Number.isInteger(tenderedBdt) || tenderedBdt < 0) {
    throw new Error("Amount received must be a whole taka amount of 0 or more");
  }
  if (tenderedBdt < feeBdt) {
    throw new Error("Amount received is less than the visit fee");
  }
  return { feeBdt, tenderedBdt, changeBdt: changeDue(feeBdt, tenderedBdt) };
}

function addDays(day: string, delta: number): string {
  const d = asDate(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return isoFromDate(d);
}

/** Monday-start week that contains `day`. */
export function weekStart(day: string): string {
  const d = asDate(day);
  const weekday = d.getUTCDay(); // 0 Sun
  const back = weekday === 0 ? 6 : weekday - 1;
  return addDays(day, -back);
}

export function periodBounds(period: IncomePeriod, on: string): { from: string; to: string } {
  if (period === "day") return { from: on, to: on };
  if (period === "week") {
    const from = weekStart(on);
    return { from, to: addDays(from, 6) };
  }
  if (period === "month") {
    const from = `${on.slice(0, 7)}-01`;
    const nextMonth = asDate(from);
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    return { from, to: addDays(isoFromDate(nextMonth), -1) };
  }
  return { from: `${on.slice(0, 4)}-01-01`, to: `${on.slice(0, 4)}-12-31` };
}

export function invoiceNo(seq: number, day: string, doctorId: string): string {
  const stamp = day.replace(/-/g, "");
  const tag = doctorId.replace(/-/g, "").slice(0, 4).toUpperCase();
  return `VF-${stamp}-${tag}-${String(seq).padStart(4, "0")}`;
}
