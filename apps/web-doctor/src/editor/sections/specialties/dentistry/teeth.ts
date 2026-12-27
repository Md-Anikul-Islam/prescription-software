/**
 * Tooth chart data. A tooth is its quadrant plus its number in it: "UR6",
 * "LLC". Quadrants are the patient's own right and left, so the patient's
 * right is drawn on the left, as the dentist sees it. Adult teeth are 1–8 and
 * baby teeth A–E, counted from the midline.
 *
 * In text a selection reads "(UR6 LL7)": no commas, so the print profile's
 * "name, note" split never cuts it. The pad and print draw it as a cross.
 */
export type Quadrant = "UR" | "UL" | "LR" | "LL";
export type ToothSet = "adult" | "baby";

export const TEETH: Record<ToothSet, string[]> = {
  adult: ["1", "2", "3", "4", "5", "6", "7", "8"],
  baby: ["A", "B", "C", "D", "E"],
};

export const QUADRANT_NAME: Record<Quadrant, string> = {
  UR: "upper right",
  UL: "upper left",
  LR: "lower right",
  LL: "lower left",
};

/** Chart rows as drawn: patient's right first. */
export const CHART_ROWS: [Quadrant, Quadrant][] = [
  ["UR", "UL"],
  ["LR", "LL"],
];

const ORDER: Quadrant[] = ["UR", "UL", "LR", "LL"];
const TOOTH = /^(UR|UL|LR|LL)([1-8A-E])$/;

/** Numbers of one quadrant left to right on the chart: 8…1 on the patient's right, 1…8 on the left. */
export function chartOrder(q: Quadrant, set: ToothSet): string[] {
  return q.endsWith("R") ? [...TEETH[set]].reverse() : TEETH[set];
}

function rank(t: string): number {
  const q = t.slice(0, 2) as Quadrant;
  return ORDER.indexOf(q) * 20 + (TEETH.adult.indexOf(t[2]) + 1 || TEETH.baby.indexOf(t[2]) + 11);
}

/** Valid teeth only, once each, in chart order. */
export function cleanTeeth(teeth: readonly string[]): string[] {
  return [...new Set(teeth.filter((t) => TOOTH.test(t)))].sort((a, b) => rank(a) - rank(b));
}

/** The selection with one tooth added or taken out; undefined when none is left. */
export function toggleTooth(teeth: readonly string[] | undefined, tooth: string): string[] | undefined {
  const cur = teeth ?? [];
  const next = cleanTeeth(cur.includes(tooth) ? cur.filter((t) => t !== tooth) : [...cur, tooth]);
  return next.length ? next : undefined;
}

/** "Dental caries" + teeth → "Dental caries (UR6 LL7)". */
export function withTeeth(label: string, teeth?: readonly string[]): string {
  return teeth?.length ? `${label} (${cleanTeeth(teeth).join(" ")})` : label;
}

export type TeethCross = Record<Quadrant, string>;

/** Numbers per quadrant, in chart order, for drawing the cross. */
export function teethCross(teeth: readonly string[]): TeethCross {
  const out: TeethCross = { UR: "", UL: "", LR: "", LL: "" };
  for (const q of ORDER) {
    const has = (n: string) => teeth.includes(q + n);
    out[q] = [...chartOrder(q, "adult").filter(has), ...chartOrder(q, "baby").filter(has)].join(" ");
  }
  return out;
}

const IN_TEXT = /\(((?:(?:UR|UL|LR|LL)[1-8A-E])(?: (?:UR|UL|LR|LL)[1-8A-E])*)\)/;

/** Text cut around its tooth selection, or null when it has none. */
export function splitTeeth(text: string): { before: string; teeth: string[]; after: string } | null {
  const m = IN_TEXT.exec(text);
  if (!m) return null;
  return { before: text.slice(0, m.index), teeth: m[1].split(" "), after: text.slice(m.index + m[0].length) };
}

/** Text with every tooth selection in it cut out: "Caries: MO (UR6); D (LL7)" has two. */
export function teethParts(text: string): (string | string[])[] {
  const cut = splitTeeth(text);
  if (!cut) return text ? [text] : [];
  return [...(cut.before ? [cut.before] : []), cut.teeth, ...teethParts(cut.after)];
}
