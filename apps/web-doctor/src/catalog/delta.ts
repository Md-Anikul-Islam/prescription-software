/**
 * Catalogue deltas (pure): what `/catalog/changes` answers, and how a stored
 * pack takes it. See apps/api/src/presets/presets.service.ts `changes`.
 */

export type TermsPackBody = { version: string; columns: string[]; terms: unknown[][]; groups: { id: string }[] } & Record<string, unknown>;

export type TermsDelta =
  | { reset: true; rev: number }
  | { reset: false; rev: number; columns: string[]; terms: unknown[][]; groups: { id: string }[]; removed: { terms: string[]; groups: string[] } };
export type MedicinesDelta = { reset: true; rev: number } | { reset: false; rev: number; columns: string[]; medicines: unknown[][]; removed: string[] };

/** "r1234" → 1234; older version strings (before delta sync) → null. */
export function revOf(version: string | null | undefined): number | null {
  const m = /^r(\d+)$/.exec(version ?? "");
  return m ? Number(m[1]) : null;
}

/** The terms pack with a delta applied (pure). Null when the columns changed: take the full pack. */
export function applyTermsDelta(body: TermsPackBody, d: Extract<TermsDelta, { reset: false }>): TermsPackBody | null {
  if (d.columns.join() !== body.columns.join()) return null;
  const cId = body.columns.indexOf("id");
  const gone = new Set([...d.removed.terms, ...d.terms.map((r) => String(r[cId]))]);
  const goneGroups = new Set([...d.removed.groups, ...d.groups.map((g) => g.id)]);
  return {
    ...body,
    version: `r${d.rev}`,
    rev: d.rev,
    terms: [...body.terms.filter((r) => !gone.has(String(r[cId]))), ...d.terms],
    groups: [...(body.groups ?? []).filter((g) => !goneGroups.has(g.id)), ...d.groups],
  };
}

