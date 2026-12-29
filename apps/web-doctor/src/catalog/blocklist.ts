/** Super Admin's medicine blocklist as it stands now, online or offline. */

import { getOrgPublicCached } from "../lib/orgControls";
import { brandIndexKey, makeBlocker, overRxLimit, withoutBlocked, type BlockCandidate, type Blocker, type BlockLine } from "./blockRules";
import { getCatalog } from "./catalog";
import type { CatalogIndex } from "./search";

let held: { sig: string; index: CatalogIndex | null; plain: Blocker; blocker: Blocker } | null = null;

/** The current blocklist. */
export function blocklist(): Blocker {
  const { blockRules, blockedBrands } = getOrgPublicCached();
  const index = getCatalog();
  const sig = JSON.stringify(blockRules) + blockedBrands.length;
  if (held && held.sig === sig && held.index === index) return held.blocker;
  const plain = makeBlocker(blockRules);
  let affected: Iterable<string> = blockedBrands;
  // The catalogue on this computer answers best; the server's list covers until it loads.
  if (plain.active && index?.hasMedicines) {
    const all = new Map<string, boolean>();
    if (blockRules.some((r) => r.kind !== "brand")) {
      for (const m of index.allMedicines()) {
        const k = brandIndexKey(m.brand);
        if (all.get(k) !== false) all.set(k, plain.blocks(m));
      }
    }
    affected = [...all].filter(([, hit]) => hit).map(([k]) => k);
  }
  held = { sig, index, plain, blocker: plain.active ? makeBlocker(blockRules, affected) : plain };
  return held.blocker;
}

/** Whether a medicine from anywhere (search, suggestions, a template, a hand-typed name) is blocked. */
export function isBlocked(m: BlockCandidate): boolean {
  const b = blocklist();
  if (!b.active) return false;
  if (held!.plain.blocks(m)) return true;
  const id = m.medicineId || m.id;
  const known = id && !m.company ? held!.index?.medicineById(id) : undefined;
  if (known) return held!.plain.blocks(known);
  if (id && m.company != null) return false;
  return b.blocksName(m.brand ?? "");
}

/** What to pass to the catalogue's search functions. */
export function catalogBlocker(): Blocker | undefined {
  const b = blocklist();
  return b.active ? held!.plain : undefined;
}

export function allowedLines<L extends BlockLine>(lines: readonly L[]) {
  return catalogBlocker() ? withoutBlocked(lines, isBlocked) : { lines: lines as L[], dropped: [] as string[] };
}

export function allowedContent<C extends { rx?: BlockLine[] }>(content: C): { content: C; dropped: string[] } {
  if (!content.rx?.length) return { content, dropped: [] };
  const { lines, dropped } = allowedLines(content.rx);
  return { content: dropped.length ? { ...content, rx: lines } : content, dropped };
}

export const BLOCKED_TEXT = "This medicine is blocked by the administrator.";
export const leftOutText = (names: string[]) => `Left out, blocked by the administrator: ${names.join(", ")}.`;
export const rxLimitProblem = (lines: readonly { brand: string }[]) => overRxLimit(lines, getOrgPublicCached().maxRxLines);
