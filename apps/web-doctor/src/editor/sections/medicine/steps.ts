import type { RxLine, RxMed, RxStep } from "../../content";

/**
 * Multi-dose steps and alternate brands on one Rx line.
 *
 * A line prints its main medicine (with any alternates: "Napa / Ace") and its
 * first dose; each step adds a row under it, led by its joiner ("এরপর"):
 *
 *   1. Tab. Napa 500 mg / Tab. Ace 500 mg
 *      ১+১+১ টি, খাবার পরে, ৫ দিন
 *      এরপর ১+০+১ টি, খাবার পরে, ৭ দিন
 *      এরপর Tab. Napa Extra — ০+০+১ টি, ১ মাস
 *
 * A step may name its own medicine; without one it is the line's medicine.
 * Kept free of other imports so the helpers can be tested with plain node.
 */

export const DEFAULT_JOINER = "এরপর";
/** Joiners offered in the step divider; the doctor may type any other. */
export const JOINER_CHOICES = ["এরপর", "তারপর", "অথবা", "প্রয়োজনে", "Then"];
export const MAX_STEPS = 8;
export const MAX_ALTERNATES = 6;

/** The sig fields a step has of its own. */
export const STEP_SIG_KEYS = ["dose", "unit", "timing", "duration", "note"] as const;
type StepSig = Pick<RxStep, (typeof STEP_SIG_KEYS)[number]>;

/** The line's medicine, without its dose. */
export function medOf(m: RxMed): RxMed {
  return { ...(m.medicineId ? { medicineId: m.medicineId } : {}), brand: m.brand, generic: m.generic, form: m.form, strength: m.strength };
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "");

/** Same catalogue medicine, or the same brand, form and strength when either has no id. */
export function sameMed(a: RxMed, b: RxMed): boolean {
  if (a.medicineId && b.medicineId) return a.medicineId === b.medicineId;
  return norm(a.brand) === norm(b.brand) && norm(a.form) === norm(b.form) && norm(a.strength) === norm(b.strength);
}

/** The next step: the last row's unit and When carried over, dose and duration left for the doctor. */
export function newStep(line: RxLine): RxStep {
  const last = line.steps?.length ? line.steps[line.steps.length - 1] : line;
  return { joiner: DEFAULT_JOINER, dose: "", unit: last.unit, timing: last.timing, duration: "" };
}

/**
 * A step seen as an Rx line, so the dose, unit, duration and remarks fields of
 * the card work on it unchanged: the step's medicine (or the line's) with the
 * step's own sig.
 */
export function stepAsLine(line: RxLine, step: RxStep): RxLine {
  const { alternates: _a, steps: _s, note: _n, ...rest } = line;
  return {
    ...rest,
    ...(step.med ? { medicineId: undefined, ...medOf(step.med) } : {}),
    dose: step.dose,
    unit: step.unit,
    timing: step.timing,
    duration: step.duration,
    ...(step.note ? { note: step.note } : {}),
  };
}

/** Only the sig fields of a patch the card made for a step line. */
export function stepPatch(patch: Partial<RxLine>): Partial<StepSig> {
  const out: Partial<StepSig> = {};
  for (const k of STEP_SIG_KEYS) if (k in patch) out[k] = patch[k] as never;
  return out;
}

/** The line's steps with one changed; a cleared note is dropped. */
export function updateStep(line: RxLine, si: number, patch: Partial<RxStep>): RxStep[] {
  return (line.steps ?? []).map((st, i) => {
    if (i !== si) return st;
    const next = { ...st, ...patch };
    if (!next.note) delete next.note;
    if (!next.med) delete next.med;
    return next;
  });
}

export function addStep(line: RxLine): RxStep[] {
  const steps = line.steps ?? [];
  return steps.length >= MAX_STEPS ? steps : [...steps, newStep(line)];
}

/** Steps without the one removed; undefined when none is left, so content stays as it was. */
export function removeStep(line: RxLine, si: number): RxStep[] | undefined {
  const steps = (line.steps ?? []).filter((_, i) => i !== si);
  return steps.length ? steps : undefined;
}

/** Alternates with one more; the main medicine and those already listed are not added again. */
export function addAlternate(line: RxLine, med: RxMed): RxMed[] {
  const alts = line.alternates ?? [];
  if (!med.brand.trim() || sameMed(line, med) || alts.some((a) => sameMed(a, med)) || alts.length >= MAX_ALTERNATES) return alts;
  return [...alts, medOf(med)];
}

export function removeAlternate(line: RxLine, ai: number): RxMed[] | undefined {
  const alts = (line.alternates ?? []).filter((_, i) => i !== ai);
  return alts.length ? alts : undefined;
}

/**
 * Swaps an alternate with the main medicine (the doctor decides Ace is the
 * main one after all). The dose rows stay where they are.
 */
export function promoteAlternate(line: RxLine, ai: number): Partial<RxLine> {
  const alts = line.alternates ?? [];
  const alt = alts[ai];
  if (!alt) return {};
  const main = medOf(line);
  return {
    medicineId: alt.medicineId,
    brand: alt.brand,
    generic: alt.generic,
    form: alt.form,
    strength: alt.strength,
    alternates: alts.map((a, i) => (i === ai ? main : a)),
  };
}

/** Every medicine a line names (main, alternates, step medicines), for safety checks. */
export function medsOfLine(line: RxLine): RxMed[] {
  const out: RxMed[] = [medOf(line)];
  for (const m of [...(line.alternates ?? []), ...(line.steps ?? []).flatMap((s) => (s.med ? [s.med] : []))]) {
    if (!out.some((o) => sameMed(o, m))) out.push(m);
  }
  return out;
}
