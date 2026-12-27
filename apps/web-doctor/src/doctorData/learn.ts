/**
 * What a saved prescription teaches (pure). Every medicine, term,
 * note and remark on it counts one use, so the doctor's list ranks by what they
 * really prescribe; a click that is removed again does not count. Text with the
 * patient's name or a phone number is never kept.
 */

import type { RxContentV2, RxMed } from "../editor/content";
import { parseCalcTermId } from "../editor/sections/onExamination/calc.ts";
import { splitRemarks, timingOf } from "../editor/sections/medicine/remarks.ts";
import { labelKey, usageKey, type ItemKind } from "./itemRules.ts";
import { MAX_NOTE, namesPatient, noteKey, noteParts } from "./notes.ts";

export type Use = { kind: ItemKind; key: string; data: Record<string, unknown> };

/** Longer text is a one-off paragraph (dictated advice), not a suggestion. */
const MAX_LABEL = 200;

export type LearnFrom = {
  /** The prescription being corrected: only what is new counts. */
  previous?: RxContentV2;
  patient?: { name?: string; nameBn?: string } | null;
  /** This doctor's notes in a section, to tell picked notes in a field apart. */
  knownNotes?: (section: string) => string[];
};

/** Every medicine, term, note and remark on a prescription, once each. */
export function usesIn(c: RxContentV2, { patient, knownNotes }: LearnFrom = {}): Use[] {
  const out = new Map<string, Use>();
  const add = (kind: ItemKind, key: string, data: Record<string, unknown>) => {
    const k = `${kind}|${key}`;
    if (!out.has(k)) out.set(k, { kind, key, data });
  };
  const med = (m: RxMed) => {
    if (!m.brand.trim()) return;
    const d = { id: m.medicineId || undefined, brand: m.brand.trim(), generic: m.generic, strength: m.strength, form: m.form };
    add("med", usageKey(d), d);
  };
  // Section keys are the add boxes' recentKey values.
  const term = (section: string, label: string, extra: Record<string, unknown> = {}) => {
    const l = label.trim();
    if (l && l.length <= MAX_LABEL && !namesPatient(l, patient)) add("term", `${section}|${labelKey(l)}`, { label: l, ...extra });
  };
  const notes = (section: string, item: string, text?: string) => {
    if (!text?.trim() || namesPatient(item, patient)) return;
    for (const n of noteParts(text, knownNotes?.(section) ?? [])) {
      if (n.length <= MAX_NOTE && !namesPatient(n, patient)) add("note", noteKey(section, item, n), { label: n, item: item.trim() });
    }
  };
  // "খাবার পরে" typed as a remark is a When option, not a remark.
  const remarks = (note?: string) => splitRemarks(note).forEach((r) => !timingOf(r) && term("rxnote", r));

  for (const l of c.rx) {
    med(l);
    remarks(l.note);
    l.alternates?.forEach(med);
    l.steps?.forEach((s) => {
      if (s.med) med(s.med);
      remarks(s.note);
    });
  }
  c.cc.forEach((i) => term("cc", i.label));
  // Drug history is what the patient takes, not what this doctor prescribes.
  c.hx.forEach((i) => i.subType !== "drug" && term(`hx.${i.subType}`, i.label));
  // Calculated findings come from the vitals; the doctor did not choose the words.
  c.oe.findings.forEach((i) => !parseCalcTermId(i.termId) && term("oe", i.label));
  c.inv.forEach((i) => term("inv", i.label));
  c.dx.forEach((i) => term("dx", i.label, i.code ? { hint: i.code } : {}));
  c.plan.forEach((i) => term(i.kind === "physio" ? "plan.physio" : "plan", i.label));
  c.physio?.forEach((i) => term("plan.physio", i.label));
  c.diet?.forEach((i) => term("diet", i.label, i.labelBn ? { labelBn: i.labelBn } : {}));
  c.adv.forEach((i) => term("adv", i.label, i.labelBn ? { labelBn: i.labelBn } : {}));
  c.fu?.texts.forEach((t) => term("fu", t));
  c.cc.forEach((i) => notes("cc", i.label, i.note));
  c.hx.forEach((i) => notes(`hx.${i.subType}`, i.label, i.note));
  c.oe.findings.forEach((i) => notes("oe", i.label, i.note));
  c.inv.forEach((i) => notes("inv", i.label, i.note));
  c.dx.forEach((i) => notes("dx", i.label, i.note));
  c.plan.forEach((i) => notes(i.kind === "physio" ? "plan.physio" : "plan", i.label, i.note));
  c.physio?.forEach((i) => notes("plan.physio", i.label, i.note));
  c.diet?.forEach((i) => notes("diet", i.label, i.note));
  return [...out.values()];
}

/** Uses to count for a save. When a saved prescription is corrected, only what is new. */
export function newUses(content: RxContentV2, from: LearnFrom = {}): Use[] {
  const uses = usesIn(content, from);
  if (!from.previous) return uses;
  const before = new Set(usesIn(from.previous, from).map((u) => `${u.kind}|${u.key}`));
  return uses.filter((u) => !before.has(`${u.kind}|${u.key}`));
}
