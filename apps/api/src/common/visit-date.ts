/**
 * Calendar "today" for queue visitDate (@db.Date).
 * Uses local Y-M-D as a UTC noon Date so Postgres DATE matches the clinic calendar
 * (avoids local-midnight → previous UTC day off-by-one).
 */
export function todayVisitDate(now = new Date()): Date {
  return new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0)
  );
}

/**
 * Include encodings that still mean “clinic today”:
 * - UTC noon of local Y-M-D (preferred write path)
 * - UTC midnight of local Y-M-D (common DATE round-trip)
 * - local midnight as Date (legacy rows)
 */
export function todayVisitDateCandidates(now = new Date()): Date[] {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const preferred = todayVisitDate(now);
  const utcMidnight = new Date(Date.UTC(y, m, d, 0, 0, 0));
  const legacy = new Date(now);
  legacy.setHours(0, 0, 0, 0);
  const key = (dt: Date) => dt.toISOString().slice(0, 10);
  const out: Date[] = [preferred];
  for (const cand of [utcMidnight, legacy]) {
    if (!out.some((x) => key(x) === key(cand))) out.push(cand);
  }
  return out;
}
