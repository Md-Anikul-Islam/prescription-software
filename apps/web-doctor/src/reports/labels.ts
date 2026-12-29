/** Words for a report's periods and comparisons. Pure. */

export type Unit = "day" | "week" | "month";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (day: string) => day.split("-").map(Number) as [number, number, number];

/** "28 Dec", "20–26 Dec", "27 Dec – 2 Jan", "Dec 2026". */
export function periodLabel(unit: Unit, from: string, to: string): string {
  const [y, m, d] = parts(from);
  const [, m2, d2] = parts(to);
  if (unit === "month") return `${MONTHS[m - 1]} ${y}`;
  if (unit === "day") return `${d} ${MONTHS[m - 1]}`;
  return m === m2 ? `${d}–${d2} ${MONTHS[m - 1]}` : `${d} ${MONTHS[m - 1]} – ${d2} ${MONTHS[m2 - 1]}`;
}

/** What "now" is compared with: the same number of days of the period before. */
export const COMPARED: Record<Unit, string> = { day: "yesterday", week: "same days last week", month: "same days last month" };
export const NOW: Record<Unit, string> = { day: "Today", week: "This week", month: "This month" };

/** "3 more", "2 fewer" or "same". No percentage: from a small number it misleads. */
export const change = (now: number, before: number): string => (now === before ? "same as" : now > before ? `${now - before} more than` : `${before - now} fewer than`);

/** A round number at or above the tallest bar, for the one grid line. */
export function niceMax(values: number[]): number {
  const max = Math.max(0, ...values);
  if (max <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 6, 8, 10].map((n) => n * step).find((n) => n >= max)!;
}
