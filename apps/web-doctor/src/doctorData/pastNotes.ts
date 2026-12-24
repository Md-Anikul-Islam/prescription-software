/**
 * The notes and medicine remarks in prescriptions saved before the app
 * remembered them (pure). scripts/fill-past-notes.mjs writes the result.
 */

import type { RxContentV2 } from "../editor/content";
import { addUse, type DoctorItem } from "./itemRules.ts";
import { usesIn } from "./learn.ts";

export type PastRx = { content: Partial<RxContentV2>; at: string; patient?: { name?: string; nameBn?: string } | null };

const EMPTY = { cc: [], hx: [], inv: [], dx: [], rx: [], plan: [], adv: [] };

/** One doctor's notes and remarks, each with the uses and score it would have by now. `known` are the notes they already have. */
export function pastNotes(list: PastRx[], known: DoctorItem[] = []): DoctorItem[] {
  const out = new Map<string, DoctorItem>();
  const notes = new Map<string, Set<string>>();
  const learn = (it: Pick<DoctorItem, "kind" | "key" | "data">) => {
    if (it.kind !== "note") return;
    const section = it.key.slice(0, it.key.indexOf("|"));
    if (!notes.has(section)) notes.set(section, new Set());
    notes.get(section)!.add(String(it.data.label ?? ""));
  };
  known.forEach(learn);
  // Oldest first, as they were written: a note once written is known in the next prescription.
  for (const rx of [...list].sort((a, b) => a.at.localeCompare(b.at))) {
    const content = { ...EMPTY, ...rx.content, oe: { vitals: {}, ...rx.content.oe, findings: rx.content.oe?.findings ?? [] } } as unknown as RxContentV2;
    const uses = usesIn(content, { patient: rx.patient, knownNotes: (s) => [...(notes.get(s) ?? [])] });
    for (const u of uses) {
      if (u.kind !== "note" && !u.key.startsWith("rxnote|")) continue;
      const k = `${u.kind}|${u.key}`;
      out.set(k, addUse(out.get(k) ?? { ...u, useCount: 0, lastUsedAt: null, updatedAt: rx.at }, rx.at));
      learn(u);
    }
  }
  return [...out.values()];
}
