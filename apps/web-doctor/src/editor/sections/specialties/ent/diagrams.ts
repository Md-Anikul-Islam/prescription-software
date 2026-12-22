/**
 * ENT line diagrams, drawn for this app. Schematic only: they show which
 * structure a finding is about. The strings are constants, so the pad and
 * print can place them as markup safely.
 */
const svg = (w: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} 100" fill="none" stroke="#222" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const label = (x: number, y: number, t: string) =>
  `<text x="${x}" y="${y}" font-size="9" font-family="Arial, sans-serif" text-anchor="middle" fill="#222" stroke="none">${t}</text>`;

/** Right eardrum: malleus handle towards the front (viewer's right), light reflex front and below. */
const RIGHT_DRUM =
  '<ellipse cx="50" cy="50" rx="38" ry="43"/><ellipse cx="50" cy="50" rx="34" ry="39" stroke-width=".8"/>' +
  '<path d="M34 20Q50 28 68 20" stroke-width="1"/><path d="M61 24Q57 38 50 52" stroke-width="4"/><path d="M61 24l6-3"/>' +
  '<path d="M50 53L62 78L72 70Z" stroke-width="1" fill="#eee"/><path d="M35 27Q33 38 38 44" stroke-width="1"/>';
const drum = (side: "L" | "R") => (side === "R" ? RIGHT_DRUM : `<g transform="matrix(-1 0 0 1 100 0)">${RIGHT_DRUM}</g>`);

/** Nose from the front: outer walls, floor and turbinates, with the septum between. */
const nose = (septum: string) =>
  svg(
    100,
    '<path d="M50 6Q30 14 20 48Q12 74 22 88H78Q88 74 80 48Q70 14 50 6Z"/>' +
      '<path d="M23 46Q36 44 34 54Q30 60 20 57M77 46Q64 44 66 54Q70 60 80 57M18 70Q35 66 33 77Q28 84 19 81M82 70Q65 66 67 77Q72 84 81 81" stroke-width="1.1"/>' +
      septum,
  );

export const ENT_DIAGRAMS = {
  larynx: {
    title: "Laryngeal inlet",
    svg: svg(
      100,
      '<path d="M22 30Q50 -6 78 30Q64 24 50 26Q36 24 22 30Z"/><path d="M22 30Q10 58 32 82Q50 94 68 82Q90 58 78 30"/>' +
        '<path d="M50 34L36 74M50 34L64 74" stroke-width="3.2"/><path d="M46 34Q28 50 30 72M54 34Q72 50 70 72" stroke-width="1"/>' +
        '<ellipse cx="35" cy="78" rx="6" ry="5"/><ellipse cx="65" cy="78" rx="6" ry="5"/><path d="M41 80Q50 74 59 80"/>',
    ),
  },
  drumBoth: { title: "Tympanic membranes", svg: svg(210, `<g>${drum("R")}</g><g transform="translate(110 0)">${drum("L")}</g>${label(6, 96, "R")}${label(204, 96, "L")}`) },
  drumLeft: { title: "Left tympanic membrane", svg: svg(100, drum("L") + label(94, 96, "L")) },
  drumRight: { title: "Right tympanic membrane", svg: svg(100, drum("R") + label(6, 96, "R")) },
  tonsils: {
    title: "Tonsils",
    svg: svg(
      100,
      '<path d="M8 52Q12 8 50 8Q88 8 92 52Q88 92 50 92Q12 92 8 52Z"/><path d="M18 62Q18 26 44 27Q46 40 50 41Q54 40 56 27Q82 26 82 62"/>' +
        '<ellipse cx="28" cy="54" rx="7" ry="13" fill="#eee"/><ellipse cx="72" cy="54" rx="7" ry="13" fill="#eee"/><path d="M20 76Q50 60 80 76"/><path d="M50 70V90" stroke-width=".9"/>',
    ),
  },
  thyroid: {
    title: "Thyroid gland",
    svg: svg(
      100,
      '<path d="M40 6V26M60 6V26M40 80V96M60 80V96"/><path d="M34 14Q24 22 20 48Q18 74 32 80Q42 78 43 62Q50 66 57 62Q58 78 68 80Q82 74 80 48Q76 22 66 14Q58 26 57 48Q50 52 43 48Q42 26 34 14Z" fill="#eee"/>' +
        '<path d="M42 72H58M42 86H58" stroke-width="1"/>',
    ),
  },
  "Normal septum": { title: "Normal septum", svg: nose('<path d="M50 14V88" stroke-width="3.2"/>') },
  "Septal thickening": { title: "Septal thickening", svg: nose('<path d="M49 14Q48 34 43 48Q43 62 48 88H52Q57 62 57 48Q52 34 51 14Z" fill="#ddd"/>') },
  "Septal spur": { title: "Septal spur", svg: nose('<path d="M50 14V60L64 66L50 71V88" stroke-width="3.2"/>') },
  "S-shaped deviation": { title: "S-shaped deviation", svg: nose('<path d="M50 14Q36 32 50 50Q64 68 50 88" stroke-width="3.2"/>') },
  "C-shaped deviation": { title: "C-shaped deviation", svg: nose('<path d="M50 14Q68 50 50 88" stroke-width="3.2"/>') },
  "Caudal / anterior deviation": { title: "Caudal / anterior deviation", svg: nose('<path d="M50 14V62Q51 76 62 88" stroke-width="3.2"/>') },
} as const;

export type EntDiagramId = keyof typeof ENT_DIAGRAMS;
