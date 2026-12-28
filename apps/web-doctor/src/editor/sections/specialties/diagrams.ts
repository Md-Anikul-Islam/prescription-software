import { ENT_DIAGRAMS } from "./ent/diagrams.ts";
import { DRAWINGS } from "./pictures/drawings.ts";

/**
 * Line diagrams for the breast, surgery and vascular forms, drawn for this
 * app like the ENT ones and those of the Pictures tab (pictures/drawings.ts). Schematic only. The strings are constants, so the pad
 * and print can place them as markup safely.
 */
const svg = (w: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} 100" fill="none" stroke="#222" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const label = (x: number, y: number, t: string, size = 7) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-family="Arial, sans-serif" text-anchor="middle" fill="#222" stroke="none">${t}</text>`;

/** One breast from the front with its quadrants; `out` is the x direction of the armpit. */
function breast(cx: number, out: 1 | -1): string {
  const q = (dx: number, y: number, t: string) => label(cx + dx * out, y, t, 6);
  return (
    `<circle cx="${cx}" cy="54" r="34"/><path d="M${cx + 25 * out} 31Q${cx + 36 * out} 22 ${cx + 40 * out} 10M${cx + 34 * out} 50Q${cx + 44 * out} 34 ${cx + 47 * out} 16"/>` +
    `<circle cx="${cx}" cy="54" r="8"/><circle cx="${cx}" cy="54" r="2.2" fill="#222"/>` +
    `<path d="M${cx} 20V46M${cx} 62V88M${cx - 34} 54H${cx - 8}M${cx + 8} 54H${cx + 34}" stroke-width=".8" stroke-dasharray="3 2"/>` +
    q(16, 42, "UOQ") + q(-16, 42, "UIQ") + q(16, 72, "LOQ") + q(-16, 72, "LIQ")
  );
}

/** One leg's arteries from the groin to the foot; `out` is the x direction of the outer side. */
const leg = (x: number, out: 1 | -1) =>
  `<path d="M${x - 9 * out} 34Q${x - 10 * out} 62 ${x - 5 * out} 92M${x + 11 * out} 28Q${x + 12 * out} 60 ${x + 6 * out} 92" stroke-width=".8"/>` +
  `<path d="M${x} 32V58" stroke-width="2.4"/><path d="M${x} 38Q${x + 6 * out} 44 ${x + 6 * out} 54" stroke-width="1.2"/>` +
  `<path d="M${x} 58Q${x + 5 * out} 64 ${x + 4 * out} 90M${x} 58Q${x - 4 * out} 68 ${x - 3 * out} 90M${x + 1 * out} 64V84" stroke-width="1.4"/>`;

const FORM_DIAGRAMS = {
  // The patient's right is on the viewer's left.
  breasts: { title: "Breasts", svg: svg(210, breast(55, -1) + breast(155, 1) + label(8, 96, "R", 9) + label(202, 96, "L", 9)) },
  abdomen: {
    title: "Abdomen",
    svg: svg(
      100,
      '<path d="M22 6Q28 30 20 50Q14 72 22 94M78 6Q72 30 80 50Q86 72 78 94"/><path d="M26 16Q50 2 74 16M24 92Q50 104 76 92"/>' +
        '<path d="M39 10V94M61 10V94M23 37H77M18 64H82" stroke-width=".8" stroke-dasharray="3 2"/><circle cx="50" cy="52" r="2.4"/>' +
        label(7, 98, "R", 9) + label(93, 98, "L", 9),
    ),
  },
  anus: {
    title: "Anal clock",
    svg: svg(
      100,
      '<circle cx="50" cy="50" r="33"/><path d="M50 38Q56 44 62 50Q56 56 50 62Q44 56 38 50Q44 44 50 38Z"/>' +
        '<path d="M50 38V24M50 62V76M38 50H24M62 50H76M42 42L32 32M58 42L68 32M42 58L32 68M58 58L68 68" stroke-width=".8"/>' +
        label(50, 13, "12", 9) + label(92, 53, "3", 9) + label(50, 95, "6", 9) + label(8, 53, "9", 9),
    ),
  },
  legArteries: {
    title: "Leg arteries",
    svg: svg(
      100,
      '<path d="M50 4V16" stroke-width="3.4"/><path d="M50 16Q40 22 32 32M50 16Q60 22 68 32" stroke-width="2.6"/>' + leg(32, -1) + leg(68, 1) + label(8, 98, "R", 9) + label(92, 98, "L", 9),
    ),
  },
} as const;

type Diagram = { title: string; svg: string; wide: boolean; /** Size of the drawing's own coordinates. */ w: number; h: number };
const sized = <K extends string>(all: Record<K, { title: string; svg: string }>, wide: (id: string) => boolean) =>
  Object.fromEntries(Object.entries<{ title: string; svg: string }>(all).map(([id, d]) => [id, { title: d.title, svg: d.svg, wide: wide(id), w: wide(id) ? 210 : 100, h: 100 }])) as Record<K, Diagram>;

/** Every drawing a form can print. */
export const DIAGRAMS = {
  ...sized(FORM_DIAGRAMS, (id) => id === "breasts"),
  ...sized(ENT_DIAGRAMS, (id) => id === "drumBoth"),
  ...(Object.fromEntries(Object.entries(DRAWINGS).map(([id, d]) => [id, { ...d, wide: true }])) as Record<keyof typeof DRAWINGS, Diagram>),
};
export type DiagramId = keyof typeof DIAGRAMS;
