import { getItem, putItem } from "../../../doctorData/items";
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

type UsualDose = Pick<RxLine, "dose" | "unit" | "timing" | "duration">;

const brandKey = (line: Pick<RxLine, "brand" | "strength">) => `b:${`${line.brand} ${line.strength}`.trim().toLowerCase()}`;
const genericKey = (line: Pick<RxLine, "generic" | "strength" | "form">) =>
  line.generic.trim() ? `g:${`${line.generic} ${line.strength} ${normalizeForm(line.form)}`.trim().toLowerCase()}` : "";

function readDose(key: string): UsualDose | null {
  const d = key ? getItem("dose", key)?.data : undefined;
  if (!d || typeof d.dose !== "string" || !d.dose) return null;
  return { dose: d.dose, unit: String(d.unit ?? ""), timing: String(d.timing ?? ""), duration: String(d.duration ?? "") };
}

/**
 * This doctor's usual dose for a medicine (FEATURE_PLAN §5.6 resolution
 * order): the one they wrote for this brand, else for this generic in this
 * form and strength. Synced to all their computers (doctorData/items.ts).
 */
export function usualDoseFor(line: Pick<RxLine, "brand" | "strength" | "generic" | "form">): { dose: UsualDose; source: "brand" | "generic" } | null {
  const b = readDose(brandKey(line));
  if (b) return { dose: b, source: "brand" };
  const g = readDose(genericKey(line));
  return g ? { dose: g, source: "generic" } : null;
}

const RECENT_MAX = 5;
const sameDose = (a: UsualDose, b: UsualDose) => a.dose === b.dose && a.unit === b.unit && a.timing === b.timing && a.duration === b.duration;

/** The last few doses kept with a key (newest first), next to the usual one. */
function readRecent(key: string): UsualDose[] {
  const r = key ? getItem("dose", key)?.data?.recent : undefined;
  if (!Array.isArray(r)) return [];
  return r
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as Record<string, unknown>).dose === "string")
    .map((x) => ({ dose: String(x.dose), unit: String(x.unit ?? ""), timing: String(x.timing ?? ""), duration: String(x.duration ?? "") }));
}

/** This doctor's recent doses for the brand, then for the generic in this form and strength (newest first). */
export function recentDosesFor(line: Pick<RxLine, "brand" | "strength" | "generic" | "form">): UsualDose[] {
  const out: UsualDose[] = [];
  for (const d of [...readRecent(brandKey(line)), ...readRecent(genericKey(line))]) {
    if (!out.some((o) => sameDose(o, d))) out.push(d);
  }
  return out;
}

/**
 * Keeps a saved line's dose as this doctor's usual one, for the brand and for its generic,
 * plus a short list of recent doses for the dose options. Unchanged doses are not sent again.
 */
export function rememberDose(line: RxLine): void {
  if (!line.dose.trim()) return;
  const d: UsualDose = { dose: line.dose, unit: line.unit, timing: line.timing, duration: line.duration };
  for (const key of [brandKey(line), genericKey(line)]) {
    if (!key) continue;
    const prev = readDose(key);
    if (prev && sameDose(prev, d)) continue;
    const recent = [d, ...readRecent(key).filter((r) => !sameDose(r, d))].slice(0, RECENT_MAX);
    putItem("dose", key, { ...d, recent });
  }
}

/** Makes a dose this doctor's default for the line's brand and generic (Make Default); keeps the recent list. */
export function setDefaultDose(line: Pick<RxLine, "brand" | "strength" | "generic" | "form">, d: UsualDose): void {
  for (const key of [brandKey(line), genericKey(line)]) {
    if (!key) continue;
    const recent = [d, ...readRecent(key).filter((r) => !sameDose(r, d))].slice(0, RECENT_MAX);
    putItem("dose", key, { ...d, recent });
  }
}

/** Clears this doctor's default for the line's brand and generic (Remove Default); recent doses stay as suggestions. */
export function clearDefaultDose(line: Pick<RxLine, "brand" | "strength" | "generic" | "form">): void {
  for (const key of [brandKey(line), genericKey(line)]) {
    if (!key || !readDose(key)) continue;
    putItem("dose", key, { dose: "", unit: "", timing: "", duration: "", recent: readRecent(key) });
  }
}

/** A line for a picked medicine, with the doctor's usual dose for it when there is one. */
export function rxLineFromPick(med: { id?: string; brand: string; generic: string; form: string; strength: string }): RxLine {
  const form = normalizeForm(med.form);
  const line = newRxLine({ ...med, form });
  line.unit = unitForForm(form);
  const usual = usualDoseFor(line);
  if (usual) Object.assign(line, usual.dose, { doseSource: usual.source, confirmed: true });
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
