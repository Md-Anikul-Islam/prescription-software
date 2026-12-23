/** Calendar days as "YYYY-MM-DD" in clinic (Bangladesh) time. Pure, see days.test.ts. */

export const clinicToday = (now = Date.now()) => new Date(now + 6 * 3_600_000).toISOString().slice(0, 10);

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const dayText = (day: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });

/** "17:30" as "5:30 pm". */
export function clock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (d: string | null | undefined): d is string => !!d && DAY.test(d) && !Number.isNaN(Date.parse(d));

/** The days the list shows: today when nothing (or nonsense) is asked, `to` never before `from`, at most 92 days. */
export function rangeOf(from: string | null | undefined, to: string | null | undefined, today: string): { from: string; to: string } {
  const f = isDay(from) ? from : isDay(to) ? to : today;
  let t = isDay(to) && to >= f ? to : f;
  if (t > addDays(f, 91)) t = addDays(f, 91);
  return { from: f, to: t };
}

/** First and last day of the month holding `day`. */
export function monthOf(day: string): [string, string] {
  const first = `${day.slice(0, 7)}-01`;
  return [first, addDays(addDays(first, 32).slice(0, 7) + "-01", -1)];
}
