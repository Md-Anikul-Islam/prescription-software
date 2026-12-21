import type { Side, Teeth } from "../../content.ts";
import { withTeeth } from "../specialties/dentistry/teeth.ts";

const SIDE: Record<Side, string> = { L: "left", R: "right", B: "both sides" };

/** An item's label with where it is: "Knee pain (left)", "Dental caries (UR6 LL7)". */
export function placed(it: { label: string; side?: Side; teeth?: Teeth }): string {
  return withTeeth(it.side ? `${it.label} (${SIDE[it.side]})` : it.label, it.teeth);
}
