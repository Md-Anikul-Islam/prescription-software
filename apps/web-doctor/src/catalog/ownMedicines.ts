/** Medicine search results with this doctor's own medicines in their place. */

import { blocklist, isBlocked } from "./blocklist";
import { listUsage, ownScore } from "./medicineDb";
import { medicineKeys, medicineQuery, medicineTier } from "./medicineMatch";
import { orderMedicines } from "./medicineOrder";

type Row = { id?: string; brand: string; generic: string; strength: string; form: string; company?: string; sponsored?: boolean };

/**
 * Orders the hits (online or offline) by the newest scores on this computer,
 * adds medicines the doctor typed by hand, which the catalogue lacks, and leaves out blocked ones.
 */
export function withOwnMedicines<T extends Row>(hits: T[], query: string): (T | Row)[] {
  const q = query.trim().toLowerCase();
  if (blocklist().blocksQuery(q)) return [];
  const words = medicineQuery(query);
  const have = new Set(hits.map((h) => h.brand.trim().toLowerCase()));
  const typed: Row[] = listUsage()
    .filter((u) => !u.id && !have.has(u.brand.toLowerCase()) && medicineTier(medicineKeys(u), words) >= 0)
    .map(({ brand, generic, strength, form }) => ({ brand, generic, strength, form }));
  return orderMedicines<T | Row>([...hits, ...typed].filter((m) => !isBlocked(m)), q, { sponsored: (m) => !!m.sponsored, own: ownScore });
}
