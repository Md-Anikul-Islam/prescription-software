import type { DoseSource, RxContentV2, RxLine } from "../../content";

export type { DoseSource, RxLine };

/** A new Rx line for a picked medicine; dose fields come from the default resolution order (E-12). */
export function newRxLine(med: { id?: string; brand: string; generic: string; form: string; strength: string }): RxLine {
  return {
    ...(med.id ? { medicineId: med.id } : {}),
    brand: med.brand,
    generic: med.generic,
    form: med.form,
    strength: med.strength,
    dose: "",
    unit: "tablet",
    timing: "after_food",
    duration: "",
    doseSource: "manual",
    confirmed: false,
  };
}

export function countMedicines(c: RxContentV2): number {
  return c.rx.length;
}

/** A dose taken from the standard rule must be confirmed by the doctor (FEATURE_PLAN §5.6). */
export function needsDoseCheck(line: RxLine): boolean {
  return line.doseSource === "standard" && !line.confirmed;
}

/** Catalogue form ("Tablet", "Syrup"…) to the pad's short form key. */
export function normalizeForm(form: string): string {
  const f = form.trim().toLowerCase();
  if (!f) return "";
  if (f.startsWith("tab")) return "tab";
  if (f.startsWith("cap")) return "cap";
  if (f.startsWith("syr")) return "syrup";
  if (f.startsWith("susp")) return "susp";
  if (f.startsWith("inj")) return "inj";
  if (f.includes("drop")) return "drop";
  if (f.startsWith("cream")) return "cream";
  if (f.startsWith("oint")) return "oint";
  if (f.includes("inhal")) return "inhaler";
  if (f.startsWith("supp")) return "supp";
  return f;
}

/** The dose unit that goes with a form. */
export function unitForForm(form: string): string {
  switch (form) {
    case "syrup":
    case "susp":
      return "teaspoon";
    case "drop":
      return "drop";
    case "inhaler":
      return "puff";
    case "inj":
    case "cream":
    case "oint":
      return "";
    default:
      return "tablet";
  }
}

const LAST_DOSE_KEY = "cos.editor.rxLastDose.v1";
type LastDose = Pick<RxLine, "dose" | "unit" | "timing" | "duration">;

function doseKey(line: Pick<RxLine, "brand" | "strength">): string {
  return `${line.brand} ${line.strength}`.trim().toLowerCase();
}

/** The dose this doctor used last time for this medicine, on this computer. */
export function lastDoseFor(line: Pick<RxLine, "brand" | "strength">): LastDose | null {
  try {
    const all = JSON.parse(localStorage.getItem(LAST_DOSE_KEY) || "{}") as Record<string, LastDose>;
    return all[doseKey(line)] ?? null;
  } catch {
    return null;
  }
}

export function rememberDose(line: RxLine): void {
  if (!line.dose) return;
  try {
    const all = JSON.parse(localStorage.getItem(LAST_DOSE_KEY) || "{}") as Record<string, LastDose>;
    all[doseKey(line)] = { dose: line.dose, unit: line.unit, timing: line.timing, duration: line.duration };
    const keys = Object.keys(all);
    // Keep the store small: drop the oldest entries past 400.
    for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete all[k];
    localStorage.setItem(LAST_DOSE_KEY, JSON.stringify(all));
  } catch {
    // Without storage the doctor picks the dose each time.
  }
}

/** A line for a picked medicine, with the doctor's last dose for it when there is one. */
export function rxLineFromPick(med: { id?: string; brand: string; generic: string; form: string; strength: string }): RxLine {
  const form = normalizeForm(med.form);
  const line = newRxLine({ ...med, form });
  line.unit = unitForForm(form);
  const last = lastDoseFor(line);
  if (last) Object.assign(line, last, { doseSource: "brand" as const, confirmed: true });
  return line;
}

/**
 * Search hits in the order a doctor expects: the brand typed exactly, brands
 * starting with it, generics starting with it, then the rest (server order
 * kept within each). Repeated brand + form + strength rows are dropped.
 */
export function rankMedicineHits<T extends { brand: string; generic: string; form: string; strength: string }>(hits: T[], query: string, limit = 12): T[] {
  const q = query.trim().toLowerCase();
  const score = (h: T) => {
    const b = h.brand.toLowerCase();
    const g = h.generic.toLowerCase();
    if (b === q) return 0;
    if (b.startsWith(q)) return 1;
    if (g.startsWith(q)) return 2;
    if (b.split(/[\s-]+/).some((w) => w.startsWith(q))) return 3;
    if (g.includes(q)) return 4;
    return 5;
  };
  // Among equal matches, the forms written most in a chamber come first.
  const FORM_ORDER = ["tab", "cap", "syrup", "susp", "drop", "inj", "cream", "oint", "inhaler", "supp"];
  const formRank = (h: T) => {
    const i = FORM_ORDER.indexOf(normalizeForm(h.form));
    return i < 0 ? FORM_ORDER.length : i;
  };
  const seen = new Set<string>();
  return hits
    .map((h, i) => ({ h, i, s: score(h), f: formRank(h) }))
    .sort((a, b) => a.s - b.s || a.f - b.f || a.i - b.i)
    .map((x) => x.h)
    .filter((h) => {
      const k = `${h.brand}|${h.form}|${h.strength}`.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
}
