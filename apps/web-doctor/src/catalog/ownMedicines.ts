/** Medicine search results with this doctor's own medicines in their place. */

import { listUsage, ownScore } from "./medicineDb";
import { orderMedicines } from "./medicineOrder";

type Row = { id?: string; brand: string; generic: string; strength: string; form: string; company?: string; sponsored?: boolean };

/**
 * Orders the hits (online or offline) by the newest scores on this computer,
 * and adds medicines the doctor typed by hand, which the catalogue lacks.
 */
export function withOwnMedicines<T extends Row>(hits: T[], query: string): (T | Row)[] {
  const q = query.trim().toLowerCase();
  const have = new Set(hits.map((h) => h.brand.trim().toLowerCase()));
  const typed: Row[] = listUsage()
    .filter((u) => !u.id && !have.has(u.brand.toLowerCase()) && u.brand.toLowerCase().split(/\s+/).some((_, i, w) => w.slice(i).join(" ").startsWith(q)))
    .map(({ brand, generic, strength, form }) => ({ brand, generic, strength, form }));
  return orderMedicines<T | Row>([...hits, ...typed], q, { sponsored: (m) => !!m.sponsored, own: ownScore });
}
