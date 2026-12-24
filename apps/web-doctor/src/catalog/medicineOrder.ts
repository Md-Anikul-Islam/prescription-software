/**
 * The order of medicine search results (pure):
 *   0  the brand typed in full
 *   1  sponsored (pharma bind) medicines related to the search
 *   2  the doctor's own medicines, highest score first
 *   3  the rest of the catalogue, in the order given (match, platform score)
 * The full brand name comes before a sponsored one, so Enter never adds a
 * different medicine than the one typed.
 * Same rule as apps/api/src/medicines/medicine-order.ts (online search).
 */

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
  // A bind by generic only: the company says whose product it is.
  if (!bb && norm(bind.company) && !norm(m.company).includes(norm(bind.company))) return false;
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
  if (q.length < 2) return [];
  return binds.filter((bind) => {
    const bg = norm(bind.generic);
    return matches(norm(bind.brand), q) || matches(bg, q) || (!!bg && brandHits.some((m) => norm(m.generic).includes(bg)));
  });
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
