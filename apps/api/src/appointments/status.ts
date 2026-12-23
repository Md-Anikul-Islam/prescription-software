/** Appointment statuses, without a database, so they can be tested on their own. */

export const APPOINTMENT_STATUSES = ["confirmed", "arrived", "completed", "followup", "no_show", "cancelled"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Still expected: holds the day, shows on the queue board, a visit closes it. */
export const OPEN_STATUSES: AppointmentStatus[] = ["confirmed", "arrived"];
/** The visit happened. `followup` = seen, and the prescription booked the next visit. */
export const SEEN_STATUSES: AppointmentStatus[] = ["completed", "followup"];

/**
 * The status to show. A confirmed visit with a queue serial that day has
 * arrived; one whose day has passed without the patient is a no-show.
 */
export function shownStatus(status: string, date: string, today: string, arrived: boolean): AppointmentStatus {
  const s = (APPOINTMENT_STATUSES as readonly string[]).includes(status) ? (status as AppointmentStatus) : legacy(status);
  if (s !== "confirmed") return s;
  if (arrived) return "arrived";
  return date < today ? "no_show" : "confirmed";
}

/** Rows written before the statuses were renamed. */
function legacy(status: string): AppointmentStatus {
  return status === "done" ? "completed" : status === "cancelled" ? "cancelled" : "confirmed";
}

/** What the patient pays: the fee less any discount, never below 0. Undefined without a fee. */
export function payable(feeBdt: number | null | undefined, discountBdt: number | null | undefined): number | undefined {
  if (feeBdt == null) return undefined;
  return Math.max(0, feeBdt - (discountBdt ?? 0));
}
