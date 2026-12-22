import { clinicDay } from "../appointments/follow-up";

/**
 * Calendar "today" for queue visitDate (@db.Date).
 * Uses the Bangladesh clinic day as UTC noon so Postgres DATE matches the
 * clinic calendar even when the API process is not in Asia/Dhaka.
 */
export function todayVisitDate(now = new Date()): Date {
  const day = clinicDay(now);
  return new Date(`${day}T12:00:00.000Z`);
}

/**
 * Include encodings that still mean “clinic today”:
 * - UTC noon of the clinic day (preferred write path)
 * - UTC midnight of the clinic day (DATE round-trip)
 */
export function todayVisitDateCandidates(now = new Date()): Date[] {
  const day = clinicDay(now);
  return [todayVisitDate(now), new Date(`${day}T00:00:00.000Z`)];
}

/** Parse a client visit day (YYYY-MM-DD or ISO) onto the clinic DATE encoding. */
export function visitDateFromClient(raw: unknown, now = new Date()): Date {
  const text = raw == null ? "" : String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const parsed = new Date(`${text}T00:00:00.000Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text) {
      return new Date(`${text}T12:00:00.000Z`);
    }
  }
  const instant = text ? new Date(text) : now;
  return todayVisitDate(Number.isNaN(instant.getTime()) ? now : instant);
}
