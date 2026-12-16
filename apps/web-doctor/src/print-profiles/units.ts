import type { Len, LenUnit, Sides } from "./types";

/** CSS reference pixel: 96 per inch. */
export const MM_PER_PX = 25.4 / 96;

export const UNIT_LABEL: Record<LenUnit, string> = { mm: "mm", px: "px", pct: "%" };

export const len = (v: number, u: LenUnit = "mm"): Len => ({ v, u });

/** Length in mm. `refMm` is what 100% means (page width or height). */
export function lenMm(l: Len, refMm: number): number {
  if (l.u === "px") return l.v * MM_PER_PX;
  if (l.u === "pct") return (l.v / 100) * refMm;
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
  const out = to === "px" ? mm / MM_PER_PX : to === "pct" ? (refMm ? (mm / refMm) * 100 : 0) : mm;
  return Math.round(out * 10) / 10;
}

/** Max sensible value per unit, for number inputs. */
export function unitMax(u: LenUnit, mmMax: number): number {
  return u === "pct" ? 100 : u === "px" ? Math.round(mmMax / MM_PER_PX) : mmMax;
}
