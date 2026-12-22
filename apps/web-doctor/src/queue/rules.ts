import type { NameMode, PublicPatient } from "./types";

/** Pure queue helpers (see rules.test.ts). */

/** The ids after moving one next to another; unchanged without a neighbour. */
export function movedOrder(ids: string[], id: string, to: { beforeId?: string; afterId?: string }): string[] {
  const anchor = to.beforeId || to.afterId;
  if (!anchor || anchor === id) return ids;
  const rest = ids.filter((x) => x !== id);
  const at = rest.indexOf(anchor);
  if (at < 0) return ids;
  rest.splice(to.beforeId ? at : at + 1, 0, id);
  return rest;
}

/** Where a dropped patient now stands: ahead of the one below, else behind the one above. */
export function neighbours(lane: string[], id: string): { beforeId?: string; afterId?: string } {
  const i = lane.indexOf(id);
  if (lane[i + 1]) return { beforeId: lane[i + 1] };
  if (i > 0) return { afterId: lane[i - 1] };
  return {};
}

function firstLetter(word: string): string {
  // TypeScript's ES2022 library has no Intl.Segmenter on some targets; Bangla needs whole clusters (বে, not ব).
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: object) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) for (const s of new Seg("bn", { granularity: "grapheme" }).segment(word)) return s.segment;
  return word.charAt(0);
}

/** A name for the waiting room: full, "Rahima B." or nothing. Same rule as the API. */
export function publicName(name: string | null | undefined, mode: NameMode): string {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (mode === "none" || !words.length) return "";
  if (mode === "full" || words.length === 1) return words.join(" ");
  return `${words.slice(0, -1).join(" ")} ${firstLetter(words[words.length - 1])}.`;
}

/** A call older than this is already old news, e.g. when a screen comes back online. */
export const FRESH_CALL_MS = 45_000;

/** Whether a call is recent enough to read aloud, measured on the server's clock. */
export function isFreshCall(calledAt: string | null | undefined, serverTime: string | undefined): boolean {
  const at = calledAt ? Date.parse(calledAt) : NaN;
  if (!Number.isFinite(at)) return false;
  const now = serverTime ? Date.parse(serverTime) : NaN;
  return !Number.isFinite(now) || now - at < FRESH_CALL_MS;
}

export const bnDigits = (n: number | string) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

/** Fills {serial} and {name}. Without a name, the commas around it go too. */
export function announcement(template: string, p: PublicPatient, lang: "en" | "bn"): string {
  const name = (lang === "bn" ? p.nameBn || p.name : p.name || p.nameBn).trim();
  return template
    .replaceAll("{serial}", lang === "bn" ? bnDigits(p.serial) : String(p.serial))
    .replaceAll("{name}", name)
    .replace(/,(\s*,)+/g, ",")
    .replace(/,\s*([.।!?])/g, "$1")
    .replace(/\s+([,.।!?])/g, "$1")
    .replace(/^[\s,]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function waitedText(since: string | undefined, now: number): string {
  const ms = since ? now - Date.parse(since) : NaN;
  if (!Number.isFinite(ms)) return "";
  const min = Math.max(0, Math.floor(ms / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
