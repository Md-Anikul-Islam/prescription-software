/**
 * Follow-up dates from a prescription (A-01): pure rules, so they are tested
 * without a database.
 */

/** Bangladesh time: the clinic day a prescription is written on. */
const CLINIC_OFFSET_MS = 6 * 60 * 60 * 1000;

/** The clinic's calendar day (YYYY-MM-DD) at `at`. */
export function clinicDay(at: Date): string {
  return new Date(at.getTime() + CLINIC_OFFSET_MS).toISOString().slice(0, 10);
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day as YYYY-MM-DD, else null ("2026-02-30", "next week"). */
export function isoDay(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = ISO_DAY.exec(raw.trim());
  if (!m) return null;
  const d = new Date(`${m[0]}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === m[0] ? m[0] : null;
}

/** At most this far ahead: a later date is a typing mistake, not a booking. */
const MAX_AHEAD_DAYS = 2 * 365;

/**
 * The follow-up day to book, or null for none: a real date on or after the visit
 * day (the date picker allows today) and not years away. The content's date
 * (`legacy`) wins over the sent one.
 */
export function followUpDay(visitDay: string, ...candidates: unknown[]): string | null {
  for (const c of candidates) {
    const day = isoDay(c);
    if (!day) continue;
    const ahead = (Date.parse(day) - Date.parse(visitDay)) / 86_400_000;
    return ahead >= 0 && ahead <= MAX_AHEAD_DAYS ? day : null;
  }
  return null;
}

export const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
