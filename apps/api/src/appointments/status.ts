/** Appointment statuses, without a database, so they can be tested on their own. */

export const APPOINTMENT_STATUSES = ["confirmed", "room_in", "completed", "followup", "no_show", "cancelled"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Still expected: holds the day, shows on the queue board, a visit closes it. */
/** `room_in`: the patient is with the doctor now (the queue's current patient). */
export const OPEN_STATUSES: AppointmentStatus[] = ["confirmed", "room_in"];
/** The visit happened. `followup` = seen, and the prescription booked the next visit. */
export const SEEN_STATUSES: AppointmentStatus[] = ["completed", "followup"];

/** The status to show: a confirmed visit whose day has passed without the patient is a no-show. */
export function shownStatus(status: string, date: string, today: string): AppointmentStatus {
  const s = (APPOINTMENT_STATUSES as readonly string[]).includes(status) ? (status as AppointmentStatus) : legacy(status);
  return s === "confirmed" && date < today ? "no_show" : s;
}

/** Rows written before the statuses were renamed (booked, done, arrived). */
function legacy(status: string): AppointmentStatus {
  return status === "done" ? "completed" : status === "cancelled" ? "cancelled" : "confirmed";
}

/** What the patient pays: the fee less any discount, never below 0. Undefined without a fee. */
export function payable(feeBdt: number | null | undefined, discountBdt: number | null | undefined): number | undefined {
  if (feeBdt == null) return undefined;
  return Math.max(0, feeBdt - (discountBdt ?? 0));
}
