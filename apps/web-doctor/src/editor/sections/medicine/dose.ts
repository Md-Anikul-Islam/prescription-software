import type { RxLine } from "../../content";
import { toBnDigits } from "../shared/padFormat.ts";

/**
 * Dose schedule helpers for the Rx line editor: per-slot doses
 * ("1+0+1" ↔ ["1","0","1"]), durations ("7d", "2w", "1m", "cont") and the
 * dose options offered for a medicine (the doctor's default, recent, common).
 */

/** A slot pill's first page of values, and its "…" page. */
export const DOSE_PAGE = ["0", "¼", "½", "¾", "1", "1½", "2", "2½", "3"];
export const DOSE_MORE = ["⅓", "1¼", "1¾", "3½", "4", "5", "6", "7", "8", "9", "10"];

/** A slot value: whole or decimal number, optionally with a fraction sign (1½, ¾, 2.5). */
const SLOT_VALUE = /^(?:\d+(?:\.\d+)?|\d*[¼⅓½¾])$/;

const FRACTIONS: Record<string, string> = { "1/4": "¼", "1/3": "⅓", "1/2": "½", "3/4": "¾", ".25": "¼", ".5": "½", ".75": "¾" };

/** "1/2" → "½", "1.5" → "1½", "০" → "0"; unknown text stays as typed. */
export function normalizeDoseValue(raw: string): string {
  let v = raw.trim().replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
  if (!v) return "0";
  if (FRACTIONS[v]) return FRACTIONS[v];
  const dec = v.match(/^(\d+)(\.\d+)$/);
  if (dec && FRACTIONS[dec[2]]) return `${dec[1] === "0" ? "" : dec[1]}${FRACTIONS[dec[2]]}`;
  const mixed = v.match(/^(\d+)\s+(\d\/\d)$/);
  if (mixed && FRACTIONS[mixed[2]]) v = `${mixed[1]}${FRACTIONS[mixed[2]]}`;
  return v;
}

/** "1+0+1" → ["1","0","1"]; null when the dose is not a per-slot schedule (e.g. "10 units"). */
export function parseSlots(dose: string): string[] | null {
  const d = dose.trim();
  if (!d) return null;
  const parts = d.split("+").map((p) => normalizeDoseValue(p));
  if (parts.length < 1 || parts.length > 4) return null;
  return parts.every((p) => SLOT_VALUE.test(p)) ? parts : null;
}

/** ["1","0","1"] → "1+0+1"; all zero → "" (no dose yet). */
export function joinSlots(slots: string[]): string {
  return slots.every((s) => s === "0") ? "" : slots.join("+");
}

type SlotKey = "day" | "m" | "noon" | "eve" | "night";
const SLOT_KEYS: Record<number, SlotKey[]> = {
  1: ["day"],
  2: ["m", "night"],
  3: ["m", "noon", "night"],
  4: ["m", "noon", "eve", "night"],
};
export const SLOT_LABEL: Record<SlotKey, { en: string; bn: string }> = {
  day: { en: "Once daily", bn: "দিনে ১ বার" },
  m: { en: "Morning", bn: "সকাল" },
  noon: { en: "Noon", bn: "দুপুর" },
  eve: { en: "Evening", bn: "বিকাল" },
  night: { en: "Night", bn: "রাত" },
};

export function slotLabels(count: number) {
  return (SLOT_KEYS[count] ?? SLOT_KEYS[3]).map((k) => SLOT_LABEL[k]);
}

/** Moves slot values to a new count by time of day: 1+0+1 as 2 a day is 1+1, as 4 a day is 1+0+0+1. */
export function resizeSlots(slots: string[], count: number): string[] {
  const from = SLOT_KEYS[slots.length] ?? SLOT_KEYS[3];
  const to = SLOT_KEYS[count] ?? SLOT_KEYS[3];
  const byKey = new Map<SlotKey, string>(from.map((k, i) => [k, slots[i]]));
  if (byKey.has("day")) byKey.set("m", byKey.get("day")!);
  if (count === 1) return [slots.find((s) => s !== "0") ?? "0"];
  return to.map((k) => byKey.get(k) ?? "0");
}

// --- Duration ---------------------------------------------------------------

export const DUR_NUM_PAGE = ["1", "2", "3", "4", "5", "6", "7", "10", "14", "15"];
export const DUR_NUM_MORE = ["8", "9", "12", "20", "21", "28", "30", "45", "60", "90"];

export type DurUnit = "d" | "w" | "m";
export type Duration = { n: number; unit: DurUnit } | { cont: true } | null;
export const DUR_UNITS: { value: DurUnit; label: string; labelBn: string }[] = [
  { value: "d", label: "Days", labelBn: "দিন" },
  { value: "w", label: "Weeks", labelBn: "সপ্তাহ" },
  { value: "m", label: "Months", labelBn: "মাস" },
];

/** "7d" / "2w" / "1m" / "cont"; null for empty or free text. */
export function parseDuration(s: string): Duration {
  const v = s.trim().toLowerCase();
  if (v === "cont") return { cont: true };
  const m = v.match(/^(\d+)\s*([dwm])$/);
  return m ? { n: Number(m[1]), unit: m[2] as DurUnit } : null;
}

/** Bangla print text for a stored duration, or null when it is free text. */
export function durationBn(s: string): string | null {
  const d = parseDuration(s);
  if (!d) return null;
  if ("cont" in d) return "চলবে";
  return `${toBnDigits(String(d.n))} ${DUR_UNITS.find((u) => u.value === d.unit)!.labelBn}`;
}

// --- Units by form ------------------------------------------------------------

export function unitsForForm(form: string): string[] {
  switch (form) {
    case "tab":
      return ["tablet"];
    case "cap":
      return ["capsule", "tablet"];
    case "syrup":
    case "susp":
      return ["teaspoon", "ml"];
    case "drop":
      return ["drop", "ml"];
    case "inhaler":
      return ["puff"];
    case "inj":
      return ["amp", "vial", "ml", "unit"];
    case "cream":
    case "oint":
      return [];
    default:
      return ["tablet", "teaspoon", "ml", "drop", "puff"];
  }
}

/** Cream / ointment: applied N times a day instead of a per-slot dose. */
export const isTopical = (form: string) => form === "cream" || form === "oint";
export const timesDailyBn = (n: number) => `দিনে ${toBnDigits(String(n))} বার`;

// --- Dose options -----------------------------------------------------------

export type DoseRegimen = Pick<RxLine, "dose" | "unit" | "timing" | "duration">;

/** Usual regimens by form: a starting point the doctor checks, not a drug-specific dose. */
export function commonFor(form: string): DoseRegimen[] {
  const r = (dose: string, unit: string, timing: string, duration: string): DoseRegimen => ({ dose, unit, timing, duration });
  switch (form) {
    case "syrup":
    case "susp":
      return [r("2+2+2", "teaspoon", "after_food", "5d"), r("1+1+1", "teaspoon", "after_food", "5d"), r("1½+1½+1½", "teaspoon", "after_food", "5d"), r("2+0+2", "teaspoon", "after_food", "7d")];
    case "drop":
      return [r("1+1+1", "drop", "after_food", "7d"), r("2+2+2", "drop", "after_food", "7d"), r("1+1+1+1", "drop", "after_food", "7d")];
    case "inhaler":
      return [r("2+0+2", "puff", "after_food", "cont"), r("1+0+1", "puff", "after_food", "1m"), r("2+2+2", "puff", "prn", "")];
    case "inj":
      return [r("1+0+0", "amp", "", "3d"), r("1+0+1", "amp", "", "5d"), r("1+1+1", "amp", "", "5d")];
    case "cream":
    case "oint":
      return [r(timesDailyBn(2), "", "", "7d"), r(timesDailyBn(3), "", "", "7d"), r(timesDailyBn(1), "", "bedtime", "14d")];
    case "supp":
      return [r("0+0+1", "tablet", "", "3d"), r("1+0+1", "tablet", "", "3d"), r("1+0+0", "tablet", "prn", "")];
    default: {
      const unit = form === "cap" ? "capsule" : "tablet";
      return [
        r("1+0+1", unit, "after_food", "7d"),
        r("1+1+1", unit, "after_food", "5d"),
        r("0+0+1", unit, "after_food", "1m"),
        r("1+0+0", unit, "before_food", "1m"),
        r("1+0+1", unit, "before_food", "14d"),
      ];
    }
  }
}

const sig = (r: DoseRegimen) => `${r.dose}|${r.unit}|${r.timing}|${r.duration}`;
export const sameRegimen = (a: DoseRegimen, b: DoseRegimen) => sig(a) === sig(b);
