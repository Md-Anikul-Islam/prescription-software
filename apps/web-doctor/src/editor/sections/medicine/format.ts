import type { RxContentV2, RxLine } from "../../content";
import { cap, toBnDigits, type PadGroup, type PadLine } from "../shared/padFormat";
import { RX_DURATIONS, RX_FORMS, RX_TIMING } from "./meta";
import { needsDoseCheck } from "./model";

const UNIT_BN: Record<string, string> = {
  tablet: "টি",
  capsule: "টি",
  ml: "মিলি",
  teaspoon: "চামচ",
  spoon: "চামচ",
  puff: "পাফ",
  drop: "ফোঁটা",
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
  const timing = RX_TIMING.find((o) => o.value === line.timing)?.labelBn ?? line.timing;
  const preset = RX_DURATIONS.find((o) => o.value === line.duration)?.labelBn;
  const custom = line.duration.match(/^(\d+)\s*d$/i);
  const duration = preset ?? (custom ? `${toBnDigits(custom[1])} দিন` : line.duration);
  return { dose, timing, duration };
}

/** Bangla sig: "১+০+১ টি, খাবার পরে, ১৪ দিন" (FEATURE_PLAN §5.6). */
export function rxSigBn(line: RxLine): string {
  const p = rxSigPartsBn(line);
  return [p.dose, p.timing, p.duration].filter(Boolean).join(", ");
}

export function formatMedicine(c: RxContentV2): PadGroup[] {
  return [
    {
      lines: c.rx.map((it, index) => {
        const sub: NonNullable<PadLine["sub"]> = [{ text: rxSigBn(it), kind: "sig" }];
        if (it.note?.trim()) sub.push({ text: it.note.trim(), kind: "note" });
        return {
          index,
          num: index + 1,
          text: [formLabel(it.form), it.brand, it.strength].filter(Boolean).join(" "),
          sub,
          aside: needsDoseCheck(it) ? { text: "Check dose", tone: "warn" as const } : undefined,
        };
      }),
    },
  ];
}
