/** Tablet/capsule dose schedule chips (DoctorKoi-style MedicineScheduleDuration). */

export type DoseLocale = "en" | "bn";

/** Canonical unit suffix for a DGDA form (empty = amount-only / free text like Apply). */
export function unitForForm(form?: string | null): string {
  const f = String(form || "").toLowerCase();
  if (/inj|ampoule|ampule|vial|iv\b|i\.?m\.?|s\.?c\.?|syringe/.test(f)) return "amp";
  if (/drop/.test(f)) return "drops";
  if (/syrup|suspension|solution|elixir|liquid/.test(f)) return "ml";
  if (/cream|ointment|gel|lotion|topical|paste/.test(f)) return "";
  if (/inhal|puff|aerosol|mdi|dpi|nebul/.test(f)) return "puffs";
  if (/sachet|powder/.test(f)) return "sachet";
  if (/cap/.test(f)) return "cap";
  if (/tab/.test(f) || !f) return "tab";
  return "";
}

/**
 * Sensible starting dose text from DGDA `form` (tablet / syrup / injection…).
 * Always the same shape for the same form — no bare "1" vs "1 tab" drift.
 */
export function defaultDoseForForm(form?: string | null): string {
  const f = String(form || "").toLowerCase();
  if (/cream|ointment|gel|lotion|topical|paste/.test(f)) return "Apply";
  const unit = unitForForm(form);
  if (unit === "ml") return "5 ml";
  if (unit === "drops") return "2 drops";
  if (unit === "puffs") return "2 puffs";
  if (unit === "amp") return "1 amp";
  if (unit === "sachet") return "1 sachet";
  if (unit === "cap") return "1 cap";
  if (unit === "tab") return "1 tab";
  return "1";
}

/**
 * Force dose into the canonical unit for this medicine form.
 * Amount comes from the dose string (or schedule pick); unit always matches form.
 */
export function canonicalizeDose(dose: string, form?: string | null): string {
  const f = String(form || "").toLowerCase();
  if (/cream|ointment|gel|lotion|topical|paste/.test(f)) {
    const t = String(dose || "").trim();
    return t && !/^[\d./¼½¾⅓⅔\s]+$/i.test(fromBanglaDigits(t)) ? t : "Apply";
  }
  const unit = unitForForm(form);
  const amount =
    normalizeDoseValue(dose) ||
    fromBanglaDigits(String(dose || "").trim()).replace(/[^\d./]/g, "") ||
    (unit === "ml" ? "5" : unit === "drops" || unit === "puffs" ? "2" : "1");
  if (!unit) return amount || "1";
  return `${amount} ${unit}`;
}

/** Canonical English values stored on the Rx line `dose` field. */
export const DOSE_SCHEDULE_PRIMARY = [
  "0",
  "1/4",
  "1/3",
  "1/2",
  "3/4",
  "1",
  "1.25",
  "1.5",
  "1.75",
  "2",
  "2.5",
  "3",
  "3.5",
  "4",
  "5",
  "6",
] as const;

export const DOSE_SCHEDULE_MORE = [
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
] as const;

export const DOSE_SCHEDULE_MORE2 = [
  "19",
  "20",
  "21",
  "22",
  "23",
  "24",
  "25",
  "26",
  "27",
  "28",
  "29",
  "30",
] as const;

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

export function toBanglaDigits(s: string): string {
  return String(s).replace(/\d/g, (d) => BN_DIGITS[Number(d)] || d);
}

export function fromBanglaDigits(s: string): string {
  return String(s).replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

/** Pretty chip label (fractions), locale-aware digits. */
export function formatDoseChip(value: string, locale: DoseLocale = "en"): string {
  const v = String(value || "").trim();
  const map: Record<string, string> = {
    "1/4": "¼",
    "1/3": "⅓",
    "1/2": "½",
    "3/4": "¾",
    "1.25": "1¼",
    "1.5": "1½",
    "1.75": "1¾",
    "2.5": "2½",
    "3.5": "3½",
  };
  const pretty = map[v] || v;
  return locale === "bn" ? toBanglaDigits(pretty) : pretty;
}

/** Normalize free-text dose to a schedule canonical value when possible. */
export function normalizeDoseValue(raw: unknown): string {
  let t = fromBanglaDigits(String(raw || "").trim());
  if (!t) return "";
  // Strip common units for matching chips
  const unitStripped = t
    .replace(/\s*(tabs?|tablets?|caps?|capsules?|ml|mL|puffs?|drops?|tsp|tbsp|sachets?|amps?|IU|units?)\b\.?/gi, "")
    .trim();
  const core = unitStripped || t;

  const aliases: Record<string, string> = {
    "0.25": "1/4",
    ".25": "1/4",
    "0.33": "1/3",
    "0.333": "1/3",
    ".5": "1/2",
    "0.5": "1/2",
    "0.75": "3/4",
    ".75": "3/4",
    "1 1/4": "1.25",
    "1¼": "1.25",
    "1 1/2": "1.5",
    "1½": "1.5",
    "1 3/4": "1.75",
    "1¾": "1.75",
    "2 1/2": "2.5",
    "2½": "2.5",
    "3 1/2": "3.5",
    "3½": "3.5",
    "¼": "1/4",
    "⅓": "1/3",
    "½": "1/2",
    "¾": "3/4",
  };
  if (aliases[core]) return aliases[core];
  if (aliases[core.toLowerCase()]) return aliases[core.toLowerCase()];

  const all = [...DOSE_SCHEDULE_PRIMARY, ...DOSE_SCHEDULE_MORE, ...DOSE_SCHEDULE_MORE2];
  if ((all as readonly string[]).includes(core)) return core;
  return core;
}

/**
 * Apply a schedule pick onto the current dose string, preserving a trailing unit
 * when the doctor already typed one (e.g. "1 tab" → "½ tab").
 */
export function applyDoseSchedulePick(
  currentDose: string,
  pick: string,
  form?: string | null
): string {
  const pickN = normalizeDoseValue(pick) || String(pick).trim();
  // Always form-canonical so Napa/Amodis never drift (1 vs 1 tab / 5 ml).
  // Unknown form → tablet unit (same as unitForForm empty default).
  void currentDose;
  return canonicalizeDose(pickN, form);
}

export function doseChipActive(currentDose: string, chipValue: string): boolean {
  const n = normalizeDoseValue(currentDose);
  return n === chipValue || n === normalizeDoseValue(chipValue);
}
