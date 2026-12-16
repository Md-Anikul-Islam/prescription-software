/**
 * Turns prescription content into pad lines that read as they will print
 * (FEATURE_PLAN §3.1, §5). Pure functions: the pad uses them now, and the
 * print renderer (P-01) can reuse them.
 */

import type { Dur, RxContentV2, RxLine } from "./content";
import {
  BP_LIMITS,
  RX_DURATIONS,
  RX_FORMS,
  RX_TIMING,
  VITALS,
  HX_SUBTYPES,
  fieldsFor,
  type SectionKey,
  type VitalKey,
} from "./sections";

export type Tone = "danger" | "warn" | "ok" | "muted";

export type PadLine = {
  /** Index of the item in its section list; clicking the line opens it. */
  index: number;
  text: string;
  /** Rx number shown before the text. */
  num?: number;
  /** Secondary line: the Bangla sig for Rx, the note elsewhere. */
  sub?: { text: string; kind: "sig" | "note" | "meta" }[];
  aside?: { text: string; tone: Tone };
};

export type PadGroup = { label?: string; lines: PadLine[] };

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

export function toBnDigits(s: string): string {
  return s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

const DUR_LONG: Record<Dur["unit"], [string, string]> = {
  d: ["day", "days"],
  w: ["week", "weeks"],
  m: ["month", "months"],
  y: ["year", "years"],
};

/** "2 days", "1 week" */
export function durLong(d?: Dur): string {
  if (!d || !Number.isFinite(d.value)) return "";
  const [one, many] = DUR_LONG[d.unit];
  return `${d.value} ${d.value === 1 ? one : many}`;
}

/** "6 y", "3 m" (History, where space is tight). Accepts "6y" / "6 y" strings too. */
export function durShort(v?: Dur | string): string {
  if (!v) return "";
  if (typeof v === "string") {
    const m = v.trim().match(/^(\d+(?:\.\d+)?)\s*([dwmy])$/i);
    return m ? `${m[1]} ${m[2].toLowerCase()}` : v.trim();
  }
  return `${v.value} ${v.unit}`;
}

/** ISO yyyy-mm-dd → dd/mm/yyyy. Other strings pass through. */
export function dateDmy(iso?: string): string {
  if (!iso) return "";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function parseIsoDate(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** "Friday, 15 January 2027" */
export function dateLong(iso?: string): string {
  const d = iso ? parseIsoDate(iso) : null;
  if (!d) return iso || "";
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function daysBetween(fromIso: string, toIso: string): number | null {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function todayIso(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function note(text?: string): PadLine["sub"] {
  return text?.trim() ? [{ text: text.trim(), kind: "note" }] : undefined;
}

// ---------------------------------------------------------------------------
// Section formatters
// ---------------------------------------------------------------------------

function formatCc(c: RxContentV2): PadGroup[] {
  const side = { L: "left", R: "right", B: "both sides" } as const;
  return [
    {
      lines: c.cc.map((it, index) => {
        const parts = [it.side ? `${it.label} (${side[it.side]})` : it.label, durLong(it.duration)];
        return { index, text: parts.filter(Boolean).join(", "), sub: note(it.note) };
      }),
    },
  ];
}

function hxFieldText(subType: string, key: string, raw: string): string {
  const def = fieldsFor("hx", subType).find((f) => f.key === key);
  if (!def) return raw;
  if (def.kind === "duration") return durShort(raw);
  if (def.kind === "date") return dateDmy(raw);
  if (def.kind === "boolean") return raw === "false" ? "stopped" : "";
  if (def.kind === "flag") return "";
  const opt = def.options?.find((o) => o.value === raw);
  return (opt ? opt.label : raw).toLowerCase();
}

function formatHx(c: RxContentV2): PadGroup[] {
  const groups: PadGroup[] = [];
  for (const sub of HX_SUBTYPES) {
    const lines: PadLine[] = [];
    c.hx.forEach((it, index) => {
      if (it.subType !== sub.key) return;
      const ordered = fieldsFor("hx", sub.key)
        .filter((f) => f.key !== "note")
        .map((f) => f.key);
      const extra = Object.keys(it.fields).filter((k) => !ordered.includes(k));
      const values = [...ordered, ...extra]
        .map((k) => (it.fields[k] ? hxFieldText(sub.key, k, it.fields[k]) : ""))
        .filter(Boolean);
      // Investigation history reads "HbA1c 8.2 %, 10/08/2026", like Investigation reports.
      let text: string;
      if (sub.key === "investigation") {
        const result = [it.fields.result, it.fields.unit].filter(Boolean).join(" ");
        text = [[it.label, result].filter(Boolean).join(" "), dateDmy(it.fields.date)]
          .filter(Boolean)
          .join(", ");
      } else {
        text = [it.label, ...values].join(", ");
      }
      const flag = it.fields.flag as "H" | "L" | "N" | undefined;
      lines.push({
        index,
        text,
        sub: note(it.note),
        aside: flag ? { text: flag, tone: flag === "N" ? "ok" : "danger" } : undefined,
      });
    });
    if (lines.length) groups.push({ label: sub.label, lines });
  }
  return groups;
}

/** BMI from height (cm) and weight (kg), one decimal. */
export function computeBmi(heightCm?: string, weightKg?: string): string {
  const h = Number(heightCm);
  const w = Number(weightKg);
  if (!(h > 0 && w > 0)) return "";
  return (w / (h / 100) ** 2).toFixed(1);
}

export type VitalFlag = { key: VitalKey; label: string; level: "high" | "low" };

/** High/low flags for recorded vitals (FEATURE_PLAN §5.4). */
export function vitalFlags(vitals: Partial<Record<VitalKey, string>>): VitalFlag[] {
  const out: VitalFlag[] = [];
  const v = { ...vitals, bmi: vitals.bmi || computeBmi(vitals.height, vitals.weight) };
  for (const def of VITALS) {
    const raw = v[def.key];
    if (!raw) continue;
    if (def.key === "bp") {
      const m = raw.match(/^(\d+)\s*\/\s*(\d+)/);
      if (!m) continue;
      const sys = Number(m[1]);
      const dia = Number(m[2]);
      if (sys >= BP_LIMITS.sysHigh || dia >= BP_LIMITS.diaHigh) out.push({ key: "bp", label: "BP", level: "high" });
      else if (sys < BP_LIMITS.sysLow || dia < BP_LIMITS.diaLow) out.push({ key: "bp", label: "BP", level: "low" });
      continue;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    if (def.high != null && n >= def.high) out.push({ key: def.key, label: def.label, level: "high" });
    else if (def.low != null && n < def.low) out.push({ key: def.key, label: def.label, level: "low" });
  }
  return out;
}

/** Pad order and wording for the vitals line (primary design, page 1). */
const VITAL_LINE: { key: VitalKey; label: string; unit: string }[] = [
  { key: "bp", label: "BP", unit: " mmHg" },
  { key: "pulse", label: "pulse", unit: "/min" },
  { key: "temp", label: "temp", unit: " °F" },
  { key: "spo2", label: "SpO₂", unit: "%" },
  { key: "rr", label: "RR", unit: "/min" },
  { key: "rbs", label: "RBS", unit: " mmol/L" },
  { key: "weight", label: "weight", unit: " kg" },
  { key: "bmi", label: "BMI", unit: "" },
];

/** Index used for the vitals line, so a click opens the Basic examination grid. */
export const VITALS_LINE_INDEX = -1;

function formatOe(c: RxContentV2): PadGroup[] {
  const vitals = { ...c.oe.vitals };
  if (!vitals.bmi) vitals.bmi = computeBmi(vitals.height, vitals.weight) || undefined;
  const parts = VITAL_LINE.filter((v) => vitals[v.key]).map(
    (v, i) => `${i === 0 ? cap(v.label) : v.label} ${vitals[v.key]}${v.unit}`,
  );
  const lines: PadLine[] = [];
  if (parts.length) {
    // BMI class (overweight…) shows in the O/E editor, not as a pad alert (primary design p.1, p.7).
    const flags = vitalFlags(c.oe.vitals).filter(
      (f) => f.key !== "bmi" && VITAL_LINE.some((v) => v.key === f.key),
    );
    lines.push({
      index: VITALS_LINE_INDEX,
      text: parts.join(", "),
      aside: flags.length
        ? { text: flags.map((f) => `${f.label} ${f.level}`).join(", "), tone: "danger" }
        : undefined,
    });
  }
  c.oe.findings.forEach((f, index) => {
    lines.push({
      index,
      text: f.value ? `${f.label}: ${f.value}` : f.label,
      sub: note(f.note),
    });
  });
  return [{ lines }];
}

function formatInv(c: RxContentV2): PadGroup[] {
  const reports: PadLine[] = [];
  const advised: PadLine[] = [];
  c.inv.forEach((it, index) => {
    if (it.mode === "report") {
      const result = [it.value, it.unit].filter(Boolean).join(" ");
      reports.push({
        index,
        text: [[it.label, result].filter(Boolean).join(" "), dateDmy(it.date)].filter(Boolean).join(", "),
        sub: note(it.note),
        aside: it.flag ? { text: it.flag, tone: it.flag === "N" ? "ok" : "danger" } : undefined,
      });
    } else {
      advised.push({ index, text: it.label, sub: note(it.note) });
    }
  });
  const groups: PadGroup[] = [];
  if (reports.length) groups.push({ label: "Reports", lines: reports });
  if (advised.length) groups.push({ label: "Advised", lines: advised });
  return groups;
}

function formatDx(c: RxContentV2): PadGroup[] {
  return [
    {
      lines: c.dx.map((it, index) => ({
        index,
        text: it.status === "provisional" ? `${it.label} (provisional)` : it.label,
        sub: note(it.note),
        aside: it.code ? { text: it.code, tone: "muted" as const } : undefined,
      })),
    },
  ];
}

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

/** Bangla sig: "১+০+১ টি, খাবার পরে, ১৪ দিন" (FEATURE_PLAN §5.6). */
export function rxSigBn(line: RxLine): string {
  const dose = line.dose ? `${toBnDigits(line.dose)} ${UNIT_BN[line.unit] ?? line.unit}`.trim() : "";
  const timing = RX_TIMING.find((o) => o.value === line.timing)?.labelBn ?? line.timing;
  const preset = RX_DURATIONS.find((o) => o.value === line.duration)?.labelBn;
  const custom = line.duration.match(/^(\d+)\s*d$/i);
  const duration = preset ?? (custom ? `${toBnDigits(custom[1])} দিন` : line.duration);
  return [dose, timing, duration].filter(Boolean).join(", ");
}

function formatRx(c: RxContentV2): PadGroup[] {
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
          aside:
            it.doseSource === "standard" && !it.confirmed
              ? { text: "Check dose", tone: "warn" as const }
              : undefined,
        };
      }),
    },
  ];
}

function formatPlan(c: RxContentV2): PadGroup[] {
  return [{ lines: c.plan.map((it, index) => ({ index, text: it.label, sub: note(it.note) })) }];
}

function formatAdv(c: RxContentV2): PadGroup[] {
  return [
    {
      lines: c.adv.map((it, index) => ({ index, text: it.labelBn || it.label, sub: note(it.note) })),
    },
  ];
}

/** "১ মাস পর" / "২ সপ্তাহ পর" / "১০ দিন পর" */
export function afterDaysBn(days: number): string {
  if (days > 0 && days % 30 === 0) return `${toBnDigits(String(days / 30))} মাস পর`;
  if (days > 0 && days % 7 === 0) return `${toBnDigits(String(days / 7))} সপ্তাহ পর`;
  return `${toBnDigits(String(days))} দিন পর`;
}

function formatFu(c: RxContentV2, today: string): PadGroup[] {
  const fu = c.fu;
  if (!fu || (!fu.date && !fu.days && fu.texts.length === 0)) return [{ lines: [] }];
  const days = fu.days ?? (fu.date ? daysBetween(today, fu.date) : null);
  const bn = [days != null && days > 0 ? afterDaysBn(days) : "", ...fu.texts].filter(Boolean).join(", ");
  const text = fu.date ? dateLong(fu.date) : bn;
  return [
    {
      lines: [
        {
          index: 0,
          text,
          sub: fu.date && bn ? [{ text: bn, kind: "sig" }] : undefined,
        },
      ],
    },
  ];
}

/** Pad lines for one section. Reads only that section's data. */
export function formatSection(key: SectionKey, c: RxContentV2, today = todayIso()): PadGroup[] {
  switch (key) {
    case "cc":
      return formatCc(c);
    case "hx":
      return formatHx(c);
    case "oe":
      return formatOe(c);
    case "inv":
      return formatInv(c);
    case "dx":
      return formatDx(c);
    case "rx":
      return formatRx(c);
    case "plan":
      return formatPlan(c);
    case "adv":
      return formatAdv(c);
    case "fu":
      return formatFu(c, today);
  }
}
