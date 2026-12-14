/** Tablet/capsule dose schedule chips (DoctorKoi-style MedicineScheduleDuration). */

export type DoseLocale = "en" | "bn";

/**
 * Sensible starting dose text from DGDA `form` (tablet / syrup / injection…).
 * Doctors can still edit freely; last-used prefs override this when present.
 */
export function defaultDoseForForm(form?: string | null): string {
  const f = String(form || "").toLowerCase();
  if (/inj|ampoule|ampule|vial|iv\b|i\.?m\.?|s\.?c\.?|syringe/.test(f)) return "1 amp";
  if (/drop/.test(f)) return "2 drops";
  if (/syrup|suspension|solution|elixir|liquid/.test(f)) return "5 ml";
  if (/cream|ointment|gel|lotion|topical|paste/.test(f)) return "Apply";
  if (/inhal|puff|aerosol|mdi|dpi|nebul/.test(f)) return "2 puffs";
  if (/sachet|powder/.test(f)) return "1 sachet";
  if (/cap/.test(f)) return "1 cap";
  if (/tab/.test(f) || !f) return "1 tab";
  return "1";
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
export function applyDoseSchedulePick(currentDose: string, pick: string): string {
  const pickN = normalizeDoseValue(pick) || String(pick).trim();
  const cur = String(currentDose || "").trim();
  if (!cur) return pickN;
  const unitMatch = cur.match(
    /\s+(tabs?|tablets?|caps?|capsules?|ml|mL|puffs?|drops?|tsp|tbsp|sachets?|amps?|IU|units?)\b.*$/i
  );
  if (unitMatch) return `${pickN}${unitMatch[0]}`;
  // Pure number / fraction already
  if (/^[\d./¼½¾⅓⅔\s]+$/.test(fromBanglaDigits(cur))) return pickN;
  return pickN;
}

export function doseChipActive(currentDose: string, chipValue: string): boolean {
  const n = normalizeDoseValue(currentDose);
  return n === chipValue || n === normalizeDoseValue(chipValue);
}
