/**
 * From structured content to what the rest of the app takes: the legacy text
 * fields and medication lines the sign API stores (FEATURE_PLAN §11.2 keeps
 * writing them), and the print payload the print profile renderer reads.
 */

import type { Chamber, DoctorProfile, Patient, QueueRow } from "../../api/types";
import { buildPayload } from "../../lib/padPrint";
import type { SheetData } from "../../print-profiles/render";
import type { Highlight, RxContentV2, RxLine } from "../content";
import { formatSection } from "../format";
import { getSpecialtySection, type SectionKey } from "../sections";
import { clockBn, dietMeals, dietText, clock } from "../sections/dietChart/format";
import { physioText } from "../sections/physiotherapy/format";
import { eyeGlassForm, glassTable } from "../sections/specialties/eye/glass";
import { entDiagrams, entExam } from "../sections/specialties/ent/exam";
import { pictureFigures, type Figure } from "../sections/specialties/pictures/pictures";
import { formDiagrams, formSheet, sectionFormLines } from "../sections/specialties/forms";
import { VITALS_LINE_INDEX } from "../sections/onExamination/model";
import { addDays } from "../sections/followUp/model";
import { formLabel, medName, rxSigPartsBn, rxStepRowsBn } from "../sections/medicine/format";
import { markAt, segsOf, type Seg } from "../sections/shared/highlight";
import { todayIso } from "../sections/shared/padFormat";

/** Printed line → its highlighted stretches. */
type Marks = Record<string, Seg[]>;
const addMark = (to: Marks, line: string, hl: Highlight | undefined, name: string, note?: string) => {
  const segs = hl ? segsOf(line, hl, name, note) : [];
  if (segs.length) to[line] = segs;
};

/** The highlights of every list line as it prints: the text fields hold words only, so colours travel beside them. */
function printMarks(c: RxContentV2, today?: string): Marks {
  const out: Marks = {};
  for (const key of ["cc", "hx", "oe", "inv", "dx", "plan"] as const) sectionLines(key, c, today, out);
  for (const a of c.adv) for (const t of [a.label, a.labelBn || a.label]) addMark(out, noted(t, a.note), a.hl, t, a.note);
  for (const d of c.diet) addMark(out, noted(dietText(d, true), d.note), d.hl, dietText(d, true), d.note);
  for (const it of Object.values(c.custom ?? {}).flat()) addMark(out, it.note?.trim() ? `${it.label}, ${it.note.trim()}` : it.label, it.hl, it.label, it.note);
  return out;
}

/** One text line per item, as on the pad; a note follows in brackets. Group labels prefix their lines. */
export function sectionLines(key: SectionKey, c: RxContentV2, today = todayIso(), marks?: Marks): string[] {
  const out: string[] = [];
  for (const g of formatSection(key, c, today)) {
    for (const l of g.lines) {
      const notes = (l.sub ?? []).filter((s) => s.kind === "note").map((s) => s.text);
      const aside = l.aside && l.aside.tone !== "muted" ? ` [${l.aside.text}]` : "";
      // A therapy's medicines follow it on the same line.
      const meds = key === "plan" ? (l.sub ?? []).filter((s) => s.kind === "med").map((s) => s.text) : [];
      const text = `${l.text}${meds.length ? `: ${meds.join("; ")}` : ""}${aside}${notes.length ? ` (${notes.join("; ")})` : ""}`;
      const line = g.label && key === "hx" ? `${g.label}: ${text}` : text;
      out.push(line);
      if (marks) addMark(marks, line, markAt(key, c, l.index), l.text, notes.join("; "));
    }
  }
  return out;
}

/** Specialty sheets as "Cardiology: NYHA class II, …" lines. */
function specialtyLines(c: RxContentV2, today: string): string[] {
  const out: string[] = [];
  for (const id of Object.keys(c.specialty ?? {})) {
    const mod = getSpecialtySection(id);
    if (!mod) continue;
    const lines = mod.format(c, today).flatMap((g) => g.lines.map((l) => l.text));
    if (lines.length) out.push(`${mod.def.title}: ${lines.join(", ")}`);
  }
  return out;
}

/** Custom section items as "Title: item" lines. Titles are the section ids until custom defs are stored. */
function customLines(c: RxContentV2): string[] {
  return Object.entries(c.custom ?? {}).flatMap(([id, items]) => items.map((it) => `${id}: ${it.label}${it.note ? ` (${it.note})` : ""}`));
}

/** The oncology treatment for print, where it has its own heading: `line` is its text among the advice. */
function treatmentPrint(c: RxContentV2, today = todayIso()): { line: string; head: string; items: string[] }[] {
  return sectionFormLines("plan", c, today).map((l) => ({ line: l.text, head: l.head, items: l.items }));
}

/** Glasses, physiotherapy or a diet chart for print, under its own heading: `lines` are its texts among the advice. */
export type ExtraBlock = {
  title: string;
  lines: string[];
  table?: { heads: string[]; rows: string[][] };
  /** Printed under the table: a text and its note. */
  items: { text: string; note?: string; hl?: Highlight }[];
};

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const noted = (text: string, n?: string) => (n?.trim() ? `${text} (${n.trim()})` : text);

/**
 * The specialty sections as printed blocks. Older readers (the patient's
 * page, the classic pad) have no such headings: for them the same words are
 * lines of the advice, English and Bangla.
 */
function extraBlocks(c: RxContentV2, today: string): (ExtraBlock & { en: string[]; bn: string[] })[] {
  const block = (title: string, en: string[], bn: string[], more: Pick<ExtraBlock, "items" | "table">) => ({ title, en: en.map(oneLine), bn: bn.map(oneLine), lines: [...en, ...bn].map(oneLine), ...more });
  const out: ReturnType<typeof block>[] = [];
  const glass = sectionFormLines("glass", c, today);
  if (glass.length) {
    const table = glassTable(formSheet(c, eyeGlassForm)) ?? undefined;
    const lines = glass.map((l) => `Eye glass: ${l.text}`);
    out.push(block("Eye glass", lines, lines, { table, items: glass.filter((l) => !(table && l.index === eyeGlassForm.lineBase)).map((l) => ({ text: l.text })) }));
  }
  if (c.physio.length) {
    const lines = c.physio.map((p) => `Physiotherapy: ${noted(physioText(p), p.note)}`);
    out.push(block("Physiotherapy", lines, lines, { items: c.physio.map((p) => ({ text: physioText(p), note: p.note, hl: p.hl })) }));
  }
  const goals = sectionFormLines("diet", c, today).map((l) => l.text);
  const meals = dietMeals(c);
  if (goals.length || meals.length) {
    const goalLines = goals.map((g) => `Diet: ${g}`);
    const en = meals.map((m) => `${m.meal.label} (${clock(m.time)}): ${m.items.map(({ it }) => noted(dietText(it), it.note)).join("; ")}`);
    const bn = meals.map((m) => `${m.meal.labelBn} (${clockBn(m.time)}): ${m.items.map(({ it }) => noted(dietText(it, true), it.note)).join("; ")}`);
    out.push(
      block("Diet chart", [...goalLines, ...en], [...goalLines, ...bn], {
        // Foods in Bangla, like the advice, for the patient to follow.
        table: meals.length ? { heads: ["সময়", "খাবার"], rows: meals.map((m) => [`${m.meal.labelBn}\n${clockBn(m.time)}`, m.items.map(({ it }) => noted(dietText(it, true), it.note)).join("\n")]) } : undefined,
        items: goals.map((text) => ({ text })),
      }),
    );
  }
  return out;
}

/** The follow-up date as yyyy-mm-dd, from the date or the day count. */
export function followUpIso(c: RxContentV2, today = todayIso()): string {
  if (!c.fu) return "";
  if (c.fu.date) return c.fu.date;
  return c.fu.days ? addDays(today, c.fu.days) : "";
}

export type LegacyText = {
  chiefComplaint: string;
  history: string;
  onExamination: string;
  investigations: string[];
  diagnosis: string;
  /** English advice and plan, one per line. */
  advice: string;
  /** Bangla advice (English where an item has no Bangla), plan, and follow-up phrases. */
  adviceBn: string;
  followUpDate: string;
};

export function legacyText(c: RxContentV2, today = todayIso()): LegacyText {
  const extra = extraBlocks(c, today);
  const plan = sectionLines("plan", c, today);
  const advEn = c.adv.map((a) => (a.note ? `${a.label} (${a.note})` : a.label));
  const advBn = c.adv.map((a) => {
    const t = a.labelBn || a.label;
    return a.note ? `${t} (${a.note})` : t;
  });
  const fuTexts = c.fu?.texts ?? [];
  return {
    chiefComplaint: sectionLines("cc", c, today).join("\n"),
    history: [...sectionLines("hx", c, today), ...customLines(c)].join("\n"),
    onExamination: [...sectionLines("oe", c, today), ...specialtyLines(c, today)].join("\n"),
    investigations: sectionLines("inv", c, today),
    diagnosis: sectionLines("dx", c, today).join("\n"),
    advice: [...extra.flatMap((b) => b.en), ...plan, ...advEn].join("\n"),
    adviceBn: [...extra.flatMap((b) => b.bn), ...plan, ...advBn, ...fuTexts].join("\n"),
    followUpDate: followUpIso(c, today),
  };
}

function instructionsWithSteps(l: RxLine): string | undefined {
  const { then, rows } = rxStepRowsBn(l);
  const steps = rows.length ? [then.trim() && `${then.trim()},`, ...rows.map((r) => r.text)].filter(Boolean).join(" ") : "";
  return [l.note?.trim(), steps].filter(Boolean).join("; ") || undefined;
}

/** A medication line in the sign API's shape. */
function signLine(l: RxLine) {
  const p = rxSigPartsBn(l);
  return {
    ...(l.medicineId ? { medicineId: l.medicineId } : {}),
    // Alternates ride on the brand ("Tab. Napa / Tab. Ace 500 mg") and later
    // dose steps on the instructions, so old readers of `lines` still see them.
    brand: [[formLabel(l.form), l.brand].filter(Boolean).join(" "), ...(l.alternates ?? []).map(medName)].join(" / "),
    generic: l.generic || undefined,
    strength: l.strength || undefined,
    dose: p.dose || undefined,
    frequency: p.timing || undefined,
    duration: p.duration || undefined,
    instructions: instructionsWithSteps(l),
    instructionsBn: instructionsWithSteps(l),
  };
}

/** Body for POST /prescriptions/sign. */
export function signPayload(c: RxContentV2, patientId: string, chamberId: string | null, today = todayIso()) {
  const t = legacyText(c, today);
  return {
    patientId,
    ...(chamberId ? { chamberId } : {}),
    chiefComplaint: t.chiefComplaint,
    diagnosis: t.diagnosis,
    advice: t.advice,
    adviceBn: t.adviceBn,
    followUpDate: t.followUpDate || undefined,
    content: c,
    lines: c.rx.filter((l) => l.brand.trim()).map(signLine),
  };
}

/** The vitals as they stand in the examination text, "" when there are none. */
function vitalsLine(c: RxContentV2, today = todayIso()): string {
  // They come first when there are any.
  return formatSection("oe", c, today)[0]?.lines[0]?.index === VITALS_LINE_INDEX ? sectionLines("oe", c, today)[0] : "";
}

/** Pictures to print: the Pictures tab, then those of the specialty forms, each picture once. */
function figures(c: RxContentV2): Figure[] {
  const own = pictureFigures(c);
  const more = [...entDiagrams(c.specialty?.[entExam.id]), ...formDiagrams(c)].filter((id) => !own.some((f) => f.id === id));
  return [...own, ...[...new Set(more)].map((id) => ({ id }))];
}

/** The print payload: the same data the print profile renderer and classic pad read. */
export function printData(opts: {
  content: RxContentV2;
  patient: Patient | null;
  doctor: DoctorProfile | undefined;
  chamber: Chamber | undefined;
  queueRow: QueueRow | null;
  saved?: { id: string; authoredOn?: string; verifyCode?: string; shareToken?: string } | null;
  today?: string;
  /** UI / pad language from the app header (en | bn). */
  locale?: "en" | "bn";
}): SheetData {
  const { content: c } = opts;
  const t = legacyText(c, opts.today);
  const meds = c.rx.map((l) => {
    const p = rxSigPartsBn(l);
    return {
      brand: l.brand,
      generic: l.generic,
      strength: l.strength,
      form: formLabel(l.form),
      dose: p.dose,
      frequency: p.timing,
      duration: p.duration,
      instruction: l.note ?? "",
      instructionBn: l.note ?? "",
      hl: l.hl,
      alternates: (l.alternates ?? []).map(medName),
      ...(() => {
        const { then, rows } = rxStepRowsBn(l);
        return rows.length ? { then, steps: rows } : { then: "", steps: [] };
      })(),
    };
  });
  const payload = buildPayload({
    patient: opts.patient as unknown as Record<string, unknown>,
    meds,
    diagnosis: t.diagnosis,
    advice: t.advice,
    adviceBn: t.adviceBn,
    extras: extraBlocks(c, opts.today ?? todayIso()).map(({ title, lines, table, items }) => ({ title, lines, table, items })),
    treatment: treatmentPrint(c, opts.today),
    marks: printMarks(c, opts.today),
    complaint: t.chiefComplaint,
    clinicalHistory: t.history,
    onExamination: t.onExamination,
    vitalsLine: vitalsLine(c, opts.today),
    diagrams: figures(c),
    investigations: t.investigations,
    followUp: t.followUpDate,
    // The doctor's own list sections: "Item, note", split again by the print profile.
    custom: Object.fromEntries(
      Object.entries(c.custom ?? {}).map(([id, items]) => [id, items.map((it) => (it.note?.trim() ? `${it.label}, ${it.note.trim()}` : it.label))]),
    ),
    chamber: opts.chamber as unknown as Record<string, unknown>,
    doctor: opts.doctor as unknown as Record<string, unknown>,
    // Vitals are in the O/E lines already, so the queue's copy is left out.
    queueRow: opts.queueRow ? { serial: opts.queueRow.serial, feeBdt: opts.queueRow.feeBdt } : null,
    rxMeta: opts.saved ?? null,
    locale: opts.locale === "en" ? "en" : "bn",
    // Paper size stored on the chamber (set in the admin panel).
    paper: opts.chamber?.paperDefault === "a4" ? "a4" : "a5",
  });
  if (!opts.saved) {
    // Not saved yet: no verify code or QR, and no "signed" status.
    payload.rx.status = "draft";
  }
  return payload;
}
