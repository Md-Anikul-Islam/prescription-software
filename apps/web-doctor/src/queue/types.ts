import type { QueueRow } from "../api/types";

/** Mirrors apps/api/src/queue/queue-rules.ts. */
export type VisitType = "new" | "followup" | "report";

export const VISIT_TYPES: VisitType[] = ["new", "followup", "report"];

type ChamberFees = { feeBdt: number | null; feeFollowupBdt?: number | null; feeReportBdt?: number | null };

/** Mirrors feeFor in apps/api/src/queue/queue-rules.ts: an empty follow-up or report fee costs the same as new. */
export function chamberFee(c: ChamberFees | null | undefined, type?: VisitType): number | undefined {
  if (!c) return undefined;
  const own = type === "followup" ? c.feeFollowupBdt : type === "report" ? c.feeReportBdt : null;
  const fee = own ?? c.feeBdt;
  return fee != null && fee > 0 ? fee : undefined;
}
export type NameMode = "full" | "short" | "none";

export type QueueSlide = {
  id: string;
  /** Data URL, or "" for a text-only slide. */
  image: string;
  title: string;
  text: string;
  fit: "cover" | "contain";
  on: boolean;
};

export type QueueSetup = {
  lang: "en" | "bn" | "both";
  names: NameMode;
  heading: string;
  notice: string;
  nextCount: number;
  slideSeconds: number;
  slides: QueueSlide[];
  voice: {
    on: boolean;
    where: "doctor" | "screen" | "both";
    chime: boolean;
    repeat: number;
    rate: number;
    textEn: string;
    textBn: string;
    next: boolean;
    nextEn: string;
    nextBn: string;
  };
  autoCall: boolean;
};

export const MAX_SLIDES = 12;

export type SetupResult = { screenKey: string; config: QueueSetup; version: string };

export type BookedPatient = {
  id: string;
  /** "HH:MM", when the appointment has one. */
  time: string | null;
  visitType: VisitType;
  patient: { id: string; name: string; nameBn?: string | null; phone?: string | null; ageYears?: number | null; sex?: string | null };
};

export type QueueBoard = { rows: QueueRow[]; booked: BookedPatient[]; setupVersion: string; serverTime?: string };

/** A patient as the waiting room sees or hears them. */
export type PublicPatient = { serial: number; name: string; nameBn: string };

export type ScreenData = {
  version: string;
  serverTime?: string;
  now: (PublicPatient & { call: string; calledAt?: string | null }) | null;
  next: PublicPatient[];
  waiting: number;
};
