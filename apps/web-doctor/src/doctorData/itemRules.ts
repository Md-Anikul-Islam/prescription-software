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
  /** Admin nudge for this doctor (M-05), added to the decayed use. Set only by the server. */
  adminAdjust?: number;
  /** Admin pin (M-05): first in its list. Set only by the server. */
  pinned?: boolean;
};

/** Days after which an unused item counts half (C-04, FEATURE_PLAN §7.2). */
export const HALF_LIFE_DAYS = 60;

type Scored = Pick<DoctorItem, "useCount" | "lastUsedAt" | "score" | "scoreAt" | "adminAdjust">;

const fade = (ms: number) => 0.5 ** (Math.max(0, ms) / 86_400_000 / HALF_LIFE_DAYS);

/**
 * How strongly to suggest an item: its score, faded to now. A term used 10
 * times last year ranks below one used 4 times this month. An item stored
 * before scores were kept starts from its use count.
 */
/**
 * The doctor's own score, without any admin nudge: the stored score faded to
 * now. An item stored before scores were kept starts from its use count.
 */
export function ownItemScore(it: Scored, now = Date.now()): number {
  const at = Date.parse(it.scoreAt ?? "");
  if (it.score != null && Number.isFinite(at)) return it.score * fade(now - at);
  if (!it.useCount) return 0;
  const last = Date.parse(it.lastUsedAt ?? "");
  return it.useCount * (Number.isFinite(last) ? fade(now - last) : 0.5 ** 4);
}

/** What the doctor's suggestions sort by: the own score plus any admin boost (M-05). */
export function itemScore(it: Scored, now = Date.now()): number {
  return ownItemScore(it, now) + (it.adminAdjust ?? 0);
}

/** The item after one more use: old use fades before the new one is added (apps/api item-score.ts). The stored score stays admin-free. */
export function addUse<T extends Scored>(it: T, at: string): T {
  return { ...it, useCount: it.useCount + 1, lastUsedAt: at, score: ownItemScore(it, Date.parse(at)) + 1, scoreAt: at };
}

/** The higher score of two copies of an item: uses still in the outbox are not on the server yet. */
function higherScore(a: Scored, b: Scored): Pick<DoctorItem, "score" | "scoreAt"> {
  const at = Math.max(Date.parse(a.scoreAt ?? "") || 0, Date.parse(b.scoreAt ?? "") || 0);
  if (!at) return {};
  const [x, y] = [ownItemScore(a, at), ownItemScore(b, at)];
  return { score: Math.max(x, y), scoreAt: new Date(at).toISOString() };
}

/** An admin lowered it to nothing: leave it out of the doctor's own list (the platform order applies). */
export function itemHidden(it: Pick<DoctorItem, "useCount" | "lastUsedAt" | "score" | "scoreAt" | "adminAdjust" | "pinned">, now = Date.now()): boolean {
  return !it.pinned && (it.adminAdjust ?? 0) < 0 && itemScore(it, now) <= 0;
}

/** The doctor's own place for a medicine (My items, 0 is first), or null when they never moved it. */
export const placeOf = (it: Pick<DoctorItem, "data">): number | null => (typeof it.data.pos === "number" ? it.data.pos : null);

/** The score that keeps placed medicines, in their order, above everything only used. Same rule in apps/api item-score.ts. */
export const placedScore = (it: Pick<DoctorItem, "data">): number => {
  const pos = placeOf(it);
  return pos === null ? 0 : Math.max(1, 1_000_000 - pos);
};

/**
 * The list after moving one item from `from` to `to`: which items get a new
 * place. Everything down to the lowest placed item is numbered, so later use
 * cannot shuffle what the doctor arranged.
 */
export function movePlaces<T extends Pick<DoctorItem, "data">>(list: T[], from: number, to: number): { it: T; pos: number }[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  const last = next.reduce((n, it, i) => (placeOf(it) !== null ? i : n), Math.max(from, to));
  return next.slice(0, last + 1).flatMap((it, pos) => (placeOf(it) === pos ? [] : [{ it, pos }]));
}

/** Best first: the doctor's own order, then admin pins, then score, then most recent use. */
export function rankItems<T extends DoctorItem>(list: T[], now = Date.now()): T[] {
  return list
    .filter((it) => !itemHidden(it, now))
    .map((it) => ({ it, s: itemScore(it, now) }))
    .sort((a, b) => placedScore(b.it) - placedScore(a.it) || Number(!!b.it.pinned) - Number(!!a.it.pinned) || b.s - a.s || (b.it.lastUsedAt ?? "").localeCompare(a.it.lastUsedAt ?? ""))
    .map((x) => x.it);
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
  // Admin pin / boost is the server's alone, whichever copy of the data wins.
  const admin = { adminAdjust: server.adminAdjust ?? 0, pinned: !!server.pinned };
  if (local.updatedAt > server.updatedAt) return { ...local, ...uses, ...admin };
  if (server.deleted) return null;
  return { ...server, ...uses, ...admin, deleted: undefined };
}

/** "Fever  " → "fever": the label part of a term key. */
export const labelKey = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** A medicine's item key: its catalogue id, or its name when typed by hand. */
export const usageKey = (m: { id?: string; brand: string; strength: string; form: string }) =>
  m.id || `${m.brand}|${m.strength}|${m.form}`.toLowerCase();
