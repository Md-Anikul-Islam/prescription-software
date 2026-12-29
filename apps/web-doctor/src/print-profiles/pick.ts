import type { PrintProfile } from "./types";

type Row = Pick<PrintProfile, "doctorId" | "isDefault">;

/** Set by an admin for everyone in the chamber: doctors use it or copy it, but can't change it. */
export const isShared = (p: Pick<PrintProfile, "doctorId">) => p.doctorId === null;

/** The profile a chamber prints with: the doctor's own default, else the one the admin set. */
export function pickDefault<T extends Row>(list: T[]): T | null {
  return list.find((p) => !isShared(p) && p.isDefault) ?? list.find(isShared) ?? null;
}
