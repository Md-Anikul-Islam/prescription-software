/**
 * The order of medicine search results (pure):
 *   0  sponsored (pharma bind) medicines related to the search (always first)
 *   1  the brand typed in full
 *   2  the doctor's own medicines, highest score first (not for a few letters
 *      inside a brand: "ap" must not put Napa before Aprocin)
 *   3  the rest of the catalogue, in the order given (match, platform score)
 * Same rule as apps/web-doctor/src/catalog/medicineOrder.ts (offline search).
 */

import { isWeakMatch } from "./medicine-match";

export type Bind = { brand: string; generic: string; company: string };
export type Med = { brand?: string | null; generic?: string | null; company?: string | null };

const norm = (s: string | null | undefined) => String(s || "").trim().toLowerCase();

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

export function orderMedicines<T extends Med>(list: T[], query: string, by: { sponsored: (m: T) => boolean; own: (m: T) => number }): T[] {
  const q = norm(query);
  return list
    .map((m, i) => {
      const score = by.own(m);
      const own = score > 0 && isWeakMatch({ brand: norm(m.brand), generic: norm(m.generic) }, q) ? 0 : score;
      const group = by.sponsored(m) ? 0 : q && norm(m.brand) === q ? 1 : own > 0 ? 2 : 3;
      return { m, i, own, group };
    })
    .sort((a, b) => a.group - b.group || b.own - a.own || a.i - b.i)
    .map((x) => x.m);
}
