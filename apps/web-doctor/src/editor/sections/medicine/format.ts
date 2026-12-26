import type { RxContentV2, RxLine, RxMed } from "../../content";
import { cap, toBnDigits, type PadGroup, type PadLine } from "../shared/padFormat";
import { RX_DURATIONS, RX_FORMS } from "./meta";
import { timingBn } from "./timing";
import { durationBn } from "./dose";
import { needsDoseCheck } from "./model";
import { stepAsLine } from "./steps";

export const UNIT_BN: Record<string, string> = {
  tablet: "টি",
  capsule: "টি",
  ml: "মিলি",
  mg: "মিগ্রা",
  teaspoon: "চামচ",
  spoon: "চামচ",
  puff: "পাফ",
  drop: "ফোঁটা",
  amp: "অ্যাম্পুল",
  vial: "ভায়াল",
  unit: "ইউনিট",
};

/** "Tab." for "tab" or "Tab" */
export function formLabel(form: string): string {
  const opt = RX_FORMS.find((o) => o.value === form.toLowerCase() || o.label.toLowerCase() === form.toLowerCase());
  const label = opt ? opt.label : cap(form);
  return label ? `${label}.` : "";
}

/** The three parts of the Bangla sig: dose with unit, when, how long. */
export function rxSigPartsBn(line: RxLine): { dose: string; timing: string; duration: string } {
  const dose = line.dose ? `${toBnDigits(line.dose)} ${UNIT_BN[line.unit] ?? line.unit}`.trim() : "";
  const timing = timingBn(line.timing);
  const preset = RX_DURATIONS.find((o) => o.value === line.duration)?.labelBn;
  const duration = preset ?? durationBn(line.duration) ?? line.duration;
  return { dose, timing, duration };
}

/** Bangla sig: "১+০+১ টি, খাবার পরে, ১৪ দিন" (FEATURE_PLAN §5.6). */
export function rxSigBn(line: RxLine): string {
  const p = rxSigPartsBn(line);
  return [p.dose, p.timing, p.duration].filter(Boolean).join(", ");
}

/** "Tab. Napa 500 mg" */
export function medName(m: RxMed): string {
  return [formLabel(m.form), m.brand, m.strength].filter(Boolean).join(" ");
}

/** The name line with its alternates: "Tab. Napa 500 mg / Tab. Ace 500 mg". */
export function medNameWithAlternates(line: RxLine): string {
  return [line, ...(line.alternates ?? [])].map(medName).join(" / ");
}

/** A line's sig with its remarks: "১+০+১ টি, খাবার পরে, ৭ দিন, দুধের সাথে". */
export function rxSigWithNoteBn(line: RxLine): string {
  return [rxSigBn(line), line.note?.trim()].filter(Boolean).join(", ");
}

/** A printed row of a line's later doses: a step's own medicine, or a dose. */
export type DoseRow = { text: string; kind: "med" | "sig" };

/** ", এরপর," after a dose row, leading into the next step; nothing when the joiner is empty. */
export const withJoiner = (text: string, joiner: string) => [text, joiner.trim() && `${joiner.trim()},`].filter(Boolean).join(", ");

/**
 * The later dose steps as printed rows (DigitalRx style). The joiner closes the
 * row before it, and a step's own medicine gets a row above its dose:
 *
 *   ½+০+০ টি, খালি পেটে, ১৫ দিন, এরপর,     ← first dose + `then`
 *   Tab. Ace Plus 500 mg                     ← rows
 *   ¼+¼+১ টি, খালি পেটে, ৬ দিন
 *
 * `then` is the joiner the first dose row ends with.
 */
export function rxStepRowsBn(line: RxLine): { then: string; rows: DoseRow[] } {
  // A step added but not filled in yet (no dose, duration or medicine of its own) is not printed.
  const steps = (line.steps ?? []).filter((st) => st.dose.trim() || st.duration.trim() || st.med);
  const rows = steps.flatMap((st, k): DoseRow[] => {
    const sig = withJoiner(rxSigWithNoteBn(stepAsLine(line, st)), steps[k + 1]?.joiner ?? "");
    return [...(st.med ? [{ text: medName(st.med), kind: "med" as const }] : []), ...(sig ? [{ text: sig, kind: "sig" as const }] : [])];
  });
  return { then: steps[0]?.joiner ?? "", rows };
}

/** Every dose row of a line, the first one included: for the pad and plain text. */
export function rxDoseRowsBn(line: RxLine): DoseRow[] {
  const { then, rows } = rxStepRowsBn(line);
  const first = withJoiner(rxSigWithNoteBn(line), rows.length ? then : "");
  return [...(first ? [{ text: first, kind: "sig" as const }] : []), ...rows];
}

export function formatMedicine(c: RxContentV2): PadGroup[] {
  return [
    {
      lines: c.rx.map((it, index) => {
        // Remarks read on the same line as the dose, when and how long: "১+০+১ টি, খাবার পরে, ৭ দিন, দুধের সাথে".
        // Later doses follow on their own rows, each led in by the row before: "…১৫ দিন, এরপর,".
        const sub: NonNullable<PadLine["sub"]> = rxDoseRowsBn(it);
        return {
          index,
          num: index + 1,
          text: medNameWithAlternates(it),
          sub,
          aside: needsDoseCheck(it) ? { text: "Check dose", tone: "warn" as const } : undefined,
        };
      }),
    },
  ];
}
