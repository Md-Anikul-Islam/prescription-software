import type { FontUnit, Len, LenUnit, Sides } from "./types";

/** CSS reference pixel: 96 per inch. */
export const MM_PER_PX = 25.4 / 96;

export const MM_PER_IN = 25.4;

export const UNIT_LABEL: Record<LenUnit, string> = { mm: "mm", px: "px", pct: "%", in: "in" };

/** Every length unit, in the order the unit menus list them. */
export const LEN_UNITS: readonly LenUnit[] = ["mm", "px", "pct", "in"];
export const FONT_UNITS: readonly FontUnit[] = ["pt", "px", "in"];

export const len = (v: number, u: LenUnit = "mm"): Len => ({ v, u });

/** Length in mm. `refMm` is what 100% means (page width or height). */
export function lenMm(l: Len, refMm: number): number {
  if (l.u === "px") return l.v * MM_PER_PX;
  if (l.u === "pct") return (l.v / 100) * refMm;
  if (l.u === "in") return l.v * MM_PER_IN;
  return l.v;
}

/** Length as CSS, for widths inside a box (% stays relative to that box). */
export function lenCss(l: Len): string {
  return l.u === "pct" ? `${l.v}%` : `${l.v}${l.u}`;
}

/** Sides in mm; top/bottom % use the page height, left/right % the page width. */
export function sidesMm(s: Sides, wMm: number, hMm: number) {
  return {
    top: lenMm({ v: s.top, u: s.u }, hMm),
    right: lenMm({ v: s.right, u: s.u }, wMm),
    bottom: lenMm({ v: s.bottom, u: s.u }, hMm),
    left: lenMm({ v: s.left, u: s.u }, wMm),
  };
}

/** Converts a value between units, so switching unit keeps the same size on paper. */
export function convertLen(v: number, from: LenUnit, to: LenUnit, refMm: number): number {
  if (from === to) return v;
  const mm = lenMm({ v, u: from }, refMm);
  const out = to === "px" ? mm / MM_PER_PX : to === "pct" ? (refMm ? (mm / refMm) * 100 : 0) : to === "in" ? mm / MM_PER_IN : mm;
  return roundFor(out, to);
}

/** Rounds to what an input in that unit shows (inches need more decimals). */
export function roundFor(v: number, u: LenUnit | FontUnit): number {
  const f = u === "in" ? 1000 : u === "mm" || u === "pt" ? 100 : 10;
  return Math.round(v * f) / f;
}

/** Step for number inputs in a unit. */
export function unitStep(u: LenUnit | FontUnit): number {
  return u === "in" ? 0.01 : u === "px" ? 1 : 0.5;
}

/** Max sensible value per unit, for number inputs. */
export function unitMax(u: LenUnit, mmMax: number): number {
  return u === "pct" ? 100 : u === "px" ? Math.round(mmMax / MM_PER_PX) : u === "in" ? roundFor(mmMax / MM_PER_IN, "in") : mmMax;
}

const PT_PER: Record<FontUnit, number> = { pt: 1, px: 0.75, in: 72 };

/** Converts a font size between pt, px and in. */
export function convertFont(v: number, from: FontUnit, to: FontUnit): number {
  return from === to ? v : roundFor((v * PT_PER[from]) / PT_PER[to], to);
}

/** Smallest and largest font size in a unit (4–96 pt). */
export function fontLimits(u: FontUnit, minPt = 4, maxPt = 96): [number, number] {
  return [convertFont(minPt, "pt", u), convertFont(maxPt, "pt", u)];
}
