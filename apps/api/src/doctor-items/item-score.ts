/**
 * A doctor's score for one item (pure). Each use adds 1; the total halves for
 * every HALF_LIFE_DAYS without use, so daily medicines rise by themselves and
 * dropped ones sink. Same rule as apps/web-doctor/src/doctorData/itemRules.ts.
 */

export const HALF_LIFE_DAYS = 60;
const DAY_MS = 86_400_000;

export type Score = { score: number; scoreAt: Date | null };

const fade = (ms: number) => 0.5 ** (Math.max(0, ms) / DAY_MS / HALF_LIFE_DAYS);

/** What the score is worth at a moment. */
export function scoreNow(s: Score, at: Date): number {
  return s.scoreAt ? s.score * fade(at.getTime() - s.scoreAt.getTime()) : 0;
}

/** One more use at `at`. Uses that arrive late (saved offline) give the same total as in order. */
export function addUse(s: Score, at: Date): Score {
  if (!s.scoreAt) return { score: 1, scoreAt: at };
  if (at >= s.scoreAt) return { score: scoreNow(s, at) + 1, scoreAt: at };
  return { score: s.score + fade(s.scoreAt.getTime() - at.getTime()), scoreAt: s.scoreAt };
}

/** The higher of two scores, compared at the later of their moments. */
export function higherScore(a: Score, b: Score): Score {
  if (!a.scoreAt) return b;
  if (!b.scoreAt) return a;
  const at = a.scoreAt > b.scoreAt ? a.scoreAt : b.scoreAt;
  return scoreNow(b, at) > scoreNow(a, at) ? b : a;
}
