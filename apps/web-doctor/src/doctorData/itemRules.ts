/**
 * Doctor items as data (pure). See apps/api/src/doctor-items for the server side.
 */

export type ItemKind = "term" | "dose" | "med" | "prefs";

export type DoctorItem = {
  kind: ItemKind;
  key: string;
  data: Record<string, unknown>;
  useCount: number;
  lastUsedAt: string | null;
  /** Last edit, on any computer: the latest edit wins. */
  updatedAt: string;
  deleted?: boolean;
};

/** Days after which an unused item counts half (C-04, FEATURE_PLAN §7.2). */
export const HALF_LIFE_DAYS = 60;

/**
 * How strongly to suggest an item: its use count, halved for every
 * HALF_LIFE_DAYS since it was last used. A term used 10 times last year
 * ranks below one used 4 times this month.
 */
export function itemScore(it: Pick<DoctorItem, "useCount" | "lastUsedAt">, now = Date.now()): number {
  if (!it.useCount) return 0;
  const last = it.lastUsedAt ? Date.parse(it.lastUsedAt) : NaN;
  const ageDays = Number.isFinite(last) ? Math.max(0, (now - last) / 86_400_000) : HALF_LIFE_DAYS * 4;
  return it.useCount * 0.5 ** (ageDays / HALF_LIFE_DAYS);
}

/**
 * What to keep when the server sends an item this computer also has. The
 * server's copy wins unless this computer edited it later (an edit not yet
 * pushed). Use counts take the higher one: uses waiting in the outbox are
 * not on the server yet, and uses on other computers are not here.
 */
export function mergeItem(local: DoctorItem | undefined, server: DoctorItem): DoctorItem | null {
  if (!local) return server.deleted ? null : server;
  const useCount = Math.max(local.useCount, server.useCount);
  const lastUsedAt = [local.lastUsedAt, server.lastUsedAt].filter(Boolean).sort().pop() ?? null;
  if (local.updatedAt > server.updatedAt) return { ...local, useCount, lastUsedAt };
  if (server.deleted) return null;
  return { ...server, useCount, lastUsedAt, deleted: undefined };
}

/** "Fever  " → "fever": the label part of a term key. */
export const labelKey = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
