/** The Summary tab: what was found on each visit date, and test results side by side. Pure. */

import type { LabRow } from "./timeline";

export type SummaryDay = { day: string; complaints: string[]; diagnoses: string[]; investigations: string[] };

/** One row per date, newest first. Two prescriptions of one day share a row, without repeats. */
export function summaryDays(visits: SummaryDay[]): SummaryDay[] {
  const days = new Map<string, SummaryDay>();
  const add = (to: string[], from: string[]) => {
    for (const x of from.map((s) => s.trim())) if (x && !to.some((o) => o.toLowerCase() === x.toLowerCase())) to.push(x);
  };
  for (const v of visits) {
    const row = days.get(v.day) ?? { day: v.day, complaints: [], diagnoses: [], investigations: [] };
    add(row.complaints, v.complaints);
    add(row.diagnoses, v.diagnoses);
    add(row.investigations, v.investigations);
    days.set(v.day, row);
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}

/** "1,200" → 1200, "< 0.5" → 0.5; "120/80" or "Positive" → null. */
export function numberIn(value: string): number | null {
  const m = /^[<>≤≥]?\s*(-?\d+(?:\.\d+)?)$/.exec(value.trim().replace(/(\d),(?=\d{2,3}(\D|$))/g, "$1"));
  return m ? Number(m[1]) : null;
}

export type TestCell = Pick<LabRow, "value" | "flag" | "unit">;
export type TestRow = {
  name: string;
  unit: string;
  cells: Record<string, TestCell>;
  /** Numeric results in the test's latest unit, oldest first: the trend line. */
  points: { day: string; value: number }[];
};

const sameUnit = (a: string, b: string) => a.replace(/\s/g, "").toLowerCase() === b.replace(/\s/g, "").toLowerCase();

/** Tests by date. `rows` come newest first (timeline.ts labRows); of one day the first result is kept. */
export function testGrid(rows: LabRow[], dayOf: (at: string) => string): { days: string[]; tests: TestRow[] } {
  const tests = new Map<string, TestRow>();
  const days = new Set<string>();
  for (const r of rows) {
    const day = dayOf(r.at);
    const key = r.name.trim().toLowerCase();
    if (!day || !key || !r.value.trim()) continue;
    days.add(day);
    const t = tests.get(key) ?? { name: r.name.trim(), unit: r.unit, cells: {}, points: [] };
    tests.set(key, t);
    if (t.cells[day]) continue;
    t.cells[day] = { value: r.value, flag: r.flag, unit: r.unit };
    const value = numberIn(r.value);
    if (value !== null && sameUnit(r.unit, t.unit)) t.points.unshift({ day, value });
  }
  return { days: [...days].sort((a, b) => b.localeCompare(a)), tests: [...tests.values()] };
}
