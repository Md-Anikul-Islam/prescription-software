/**
 * The order of medicine search results (pure):
 *   0  the brand typed in full
 *   1  sponsored (pharma bind) medicines related to the search
 *   2  the doctor's own medicines, highest score first
 *   3  the rest of the catalogue, in the order given (match, platform score)
 * The full brand name comes before a sponsored one, so Enter never adds a
 * different medicine than the one typed.
 * Same rule as apps/web-doctor/src/catalog/medicineOrder.ts (offline search).
 */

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
  // A bind by generic only: the company says whose product it is.
  if (!bb && norm(bind.company) && !norm(m.company).includes(norm(bind.company))) return false;
  return bb ? true : !!g;
}

export function orderMedicines<T extends Med>(list: T[], query: string, by: { sponsored: (m: T) => boolean; own: (m: T) => number }): T[] {
  const q = norm(query);
  return list
    .map((m, i) => {
      const own = by.own(m);
      const group = q && norm(m.brand) === q ? 0 : by.sponsored(m) ? 1 : own > 0 ? 2 : 3;
      return { m, i, own, group };
    })
    .sort((a, b) => a.group - b.group || b.own - a.own || a.i - b.i)
    .map((x) => x.m);
}
