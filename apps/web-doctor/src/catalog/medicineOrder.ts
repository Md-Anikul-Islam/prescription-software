/**
 * The order of medicine search results (pure):
 *   0  sponsored (pharma bind) medicines related to the search (always first)
 *   1  the brand typed in full
 *   2  the doctor's own medicines, highest score first (not for a few letters
 *      inside a brand: "ap" must not put Napa before Aprocin)
 *   3  the rest of the catalogue, in the order given (match, platform score)
 * Same rule as apps/api/src/medicines/medicine-order.ts (online search).
 */

import { isWeakMatch } from "./medicineMatch.ts";

export type Bind = { brand: string; generic: string; company: string };
type Med = { brand: string; generic: string; company?: string };

const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase();

/** The medicine is the bound product itself, not a rival with the same generic. */
export function isBoundProduct(m: Med, bind: Bind): boolean {
  const b = norm(m.brand);
  const g = norm(m.generic);
  const bb = norm(bind.brand);
  const bg = norm(bind.generic);
  if (!bb && !bg) return false;
  if (bb && b !== bb && !b.startsWith(`${bb} `)) return false;
  if (bg && g && !g.includes(bg) && !bg.includes(g)) return false;
  // The sponsor's own product: another company's brand of the same name is not it.
  const bc = norm(bind.company);
  const c = norm(m.company);
  if (bc && (c || !bb) && !c.includes(bc)) return false;
  return bb ? true : !!g;
}

const matches = (field: string, q: string) =>
  !!field && (field.startsWith(q) || q.startsWith(field) || field.split(/[\s+\-/]+/).some((w) => w.startsWith(q)) || (q.length >= 4 && field.includes(q)));

/**
 * The binds a search is about: the bound brand or generic was typed, or a
 * rival brand with the bound generic (`brandHits`: medicines whose brand matched).
 */
export function activeBinds(binds: Bind[], query: string, brandHits: Med[]): Bind[] {
  const q = norm(query);
  if (!q) return [];
  return binds.filter((bind) => {
    const bg = norm(bind.generic);
    // One letter: only the bound names themselves, or every bind would match.
    if (q.length === 1) return matches(norm(bind.brand), q) || matches(bg, q);
    return matches(norm(bind.brand), q) || matches(bg, q) || (!!bg && brandHits.some((m) => norm(m.generic).includes(bg)));
  });
}

/**
 * The sponsored products to suggest in an empty box: one of each bind in turn,
 * then their next form or strength, at most `each` of one bind.
 */
export function sponsoredFirst<T extends Med>(list: T[], binds: Bind[], each = 3): T[] {
  const byBind = binds.map((b) => list.filter((m) => isBoundProduct(m, b)).slice(0, each));
  const out = new Set<T>();
  for (let i = 0; i < each; i++) for (const own of byBind) if (own[i]) out.add(own[i]);
  return [...out];
}

export function orderMedicines<T extends Med>(list: T[], query: string, by: { sponsored: (m: T) => boolean; own: (m: T) => number }): T[] {
  const q = norm(query);
  return list
    .map((m, i) => {
      const score = by.own(m);
      const own = score > 0 && isWeakMatch(m, q) ? 0 : score;
      const group = by.sponsored(m) ? 0 : q && norm(m.brand) === q ? 1 : own > 0 ? 2 : 3;
      return { m, i, own, group };
    })
    .sort((a, b) => a.group - b.group || b.own - a.own || a.i - b.i)
    .map((x) => x.m);
}
