/**
 * Doctor items as data (pure). See apps/api/src/doctor-items for the server side.
 */

export type ItemKind = "term" | "note" | "dose" | "med" | "prefs";

export type DoctorItem = {
  kind: ItemKind;
  key: string;
  data: Record<string, unknown>;
  useCount: number;
  lastUsedAt: string | null;
  /** +1 per use, halved for every HALF_LIFE_DAYS without use, as of `scoreAt`. */
  score?: number;
  scoreAt?: string | null;
  /** Last edit, on any computer: the latest edit wins. */
  updatedAt: string;
  deleted?: boolean;
};

/** Days after which an unused item counts half (C-04, FEATURE_PLAN §7.2). */
export const HALF_LIFE_DAYS = 60;

type Scored = Pick<DoctorItem, "useCount" | "lastUsedAt" | "score" | "scoreAt">;

const fade = (ms: number) => 0.5 ** (Math.max(0, ms) / 86_400_000 / HALF_LIFE_DAYS);

/**
 * How strongly to suggest an item: its score, faded to now. A term used 10
 * times last year ranks below one used 4 times this month. An item stored
 * before scores were kept starts from its use count.
 */
export function itemScore(it: Scored, now = Date.now()): number {
  const at = Date.parse(it.scoreAt ?? "");
  if (it.score != null && Number.isFinite(at)) return it.score * fade(now - at);
  if (!it.useCount) return 0;
  const last = Date.parse(it.lastUsedAt ?? "");
  return it.useCount * (Number.isFinite(last) ? fade(now - last) : 0.5 ** 4);
}

/** The item after one more use: old use fades before the new one is added (apps/api item-score.ts). */
export function addUse<T extends Scored>(it: T, at: string): T {
  return { ...it, useCount: it.useCount + 1, lastUsedAt: at, score: itemScore(it, Date.parse(at)) + 1, scoreAt: at };
}

/** The higher score of two copies of an item: uses still in the outbox are not on the server yet. */
function higherScore(a: Scored, b: Scored): Pick<DoctorItem, "score" | "scoreAt"> {
  const at = Math.max(Date.parse(a.scoreAt ?? "") || 0, Date.parse(b.scoreAt ?? "") || 0);
  if (!at) return {};
  const [x, y] = [itemScore(a, at), itemScore(b, at)];
  return { score: Math.max(x, y), scoreAt: new Date(at).toISOString() };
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
  const uses = { useCount, lastUsedAt, ...higherScore(local, server) };
  if (local.updatedAt > server.updatedAt) return { ...local, ...uses };
  if (server.deleted) return null;
  return { ...server, ...uses, deleted: undefined };
}

/** "Fever  " → "fever": the label part of a term key. */
export const labelKey = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** A medicine's item key: its catalogue id, or its name when typed by hand. */
export const usageKey = (m: { id?: string; brand: string; strength: string; form: string }) =>
  m.id || `${m.brand}|${m.strength}|${m.form}`.toLowerCase();
