import type { PhysioItem, RxContentV2, Side } from "../../content";

export type { PhysioItem };

export function newPhysioItem(label: string): PhysioItem {
  return { label: label.trim() };
}

export const countPhysio = (c: RxContentV2): number => c.physio.length;

const SIDE: Record<Side, string> = { L: "left", R: "right", B: "both" };

/** "both knees" needs grammar, so the side follows: "Knee (right)". */
export const physioPlace = (it: PhysioItem): string => [it.region, it.side && (it.region ? `(${SIDE[it.side]})` : SIDE[it.side])].filter(Boolean).join(" ");
