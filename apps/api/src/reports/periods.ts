/** The days, weeks or months a report counts over. Pure; days are clinic days (yyyy-mm-dd). */

export const UNITS = ["day", "week", "month"] as const;
export type Unit = (typeof UNITS)[number];
/** Both ends are included. */
export type Period = { from: string; to: string };

/** How many bars each view shows. */
export const BARS: Record<Unit, number> = { day: 14, week: 12, month: 12 };

const DAY_MS = 86_400_000;
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => iso(new Date(at(day).getTime() + n * DAY_MS));

/** First day of the period holding `day`. Weeks start on Saturday, as in Bangladesh. */
export function startOf(unit: Unit, day: string): string {
  if (unit === "month") return `${day.slice(0, 7)}-01`;
  return unit === "week" ? addDays(day, -((at(day).getUTCDay() + 1) % 7)) : day;
}

function shift(unit: Unit, start: string, n: number): string {
  if (unit !== "month") return addDays(start, n * (unit === "week" ? 7 : 1));
  const d = at(start);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
}

/** The last `count` periods, oldest first; the last one holds today and is not over yet. */
export function periods(unit: Unit, today: string, count = BARS[unit]): Period[] {
  const now = startOf(unit, today);
  return Array.from({ length: count }, (_, i) => {
    const from = shift(unit, now, i - count + 1);
    return { from, to: addDays(shift(unit, from, 1), -1) };
  });
}

/**
 * This period so far, and the same number of days of the one before: a week two
 * days old is compared with two days, not with a whole week.
 */
export function soFar(unit: Unit, today: string): { now: Period; before: Period } {
  const from = startOf(unit, today);
  const prev = shift(unit, from, -1);
  const days = Math.round((at(today).getTime() - at(from).getTime()) / DAY_MS);
  const end = addDays(prev, days);
  const last = addDays(from, -1);
  return { now: { from, to: today }, before: { from: prev, to: end > last ? last : end } };
}

/** The most frequent names in lists of diagnosis lines, without notes, sides and codes. */
export function topDiagnoses(texts: (string | null)[], take = 5): { name: string; count: number }[] {
  const seen = new Map<string, { name: string; count: number }>();
  for (const text of texts) {
    const names = new Map<string, string>();
    for (const line of (text ?? "").split("\n")) {
      const name = line.replace(/\s*[([].*$/, "").trim();
      if (name) names.set(name.toLowerCase(), name);
    }
    for (const [key, name] of names) seen.set(key, { name: seen.get(key)?.name ?? name, count: (seen.get(key)?.count ?? 0) + 1 });
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, take);
}
