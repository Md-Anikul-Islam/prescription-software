import type { OeContent, OeFinding, RxContentV2 } from "../../content";

export type { OeContent, OeFinding };

/** Index used for the vitals line, so a click opens the Basic examination grid. */
export const VITALS_LINE_INDEX = -1;

export function newFinding(label: string, value?: string, termId?: string): OeFinding {
  return { label: label.trim(), ...(value ? { value } : {}), ...(termId ? { termId } : {}) };
}

/** Findings, plus one for the vitals line when any vital is recorded. */
export function countOnExamination(c: RxContentV2): number {
  const hasVitals = Object.values(c.oe.vitals).some(Boolean);
  return c.oe.findings.length + (hasVitals ? 1 : 0);
}
