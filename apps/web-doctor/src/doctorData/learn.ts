/**
 * What a saved prescription teaches (pure). Every medicine and term on it
 * counts one use, so the doctor's list ranks by what they really prescribe;
 * a click that is removed again does not count.
 */

import type { RxContentV2, RxMed } from "../editor/content";
import { parseCalcTermId } from "../editor/sections/onExamination/calc.ts";
import { labelKey, usageKey, type ItemKind } from "./itemRules.ts";

export type Use = { kind: ItemKind; key: string; data: Record<string, unknown> };

/** Longer text is a one-off paragraph (dictated advice), not a suggestion. */
const MAX_LABEL = 200;

/** Every medicine and term on a prescription, once each. */
export function usesIn(c: RxContentV2): Use[] {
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
    if (l && l.length <= MAX_LABEL) add("term", `${section}|${labelKey(l)}`, { label: l, ...extra });
  };

  for (const l of c.rx) {
    med(l);
    l.alternates?.forEach(med);
    l.steps?.forEach((s) => s.med && med(s.med));
  }
  c.cc.forEach((i) => term("cc", i.label));
  // Drug history is what the patient takes, not what this doctor prescribes.
  c.hx.forEach((i) => i.subType !== "drug" && term(`hx.${i.subType}`, i.label));
  // Calculated findings come from the vitals; the doctor did not choose the words.
  c.oe.findings.forEach((i) => !parseCalcTermId(i.termId) && term("oe", i.label));
  c.inv.forEach((i) => term("inv", i.label));
  c.dx.forEach((i) => term("dx", i.label, i.code ? { hint: i.code } : {}));
  c.plan.forEach((i) => term(i.kind === "physio" ? "plan.physio" : "plan", i.label));
  c.adv.forEach((i) => term("adv", i.label, i.labelBn ? { labelBn: i.labelBn } : {}));
  c.fu?.texts.forEach((t) => term("fu", t));
  return [...out.values()];
}

/** Uses to count for a save. When a saved prescription is corrected, only what is new. */
export function newUses(content: RxContentV2, previous?: RxContentV2): Use[] {
  const uses = usesIn(content);
  if (!previous) return uses;
  const before = new Set(usesIn(previous).map((u) => `${u.kind}|${u.key}`));
  return uses.filter((u) => !before.has(`${u.kind}|${u.key}`));
}
