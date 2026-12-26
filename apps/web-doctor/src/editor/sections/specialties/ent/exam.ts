import type { SpecialtySheet } from "../../../content.ts";
import type { SpecialtyForm } from "../forms/types.ts";
import type { EntDiagramId } from "./diagrams.ts";

export const SEPTUM = [
  "Normal septum",
  "Septal thickening",
  "Septal spur",
  "S-shaped deviation",
  "C-shaped deviation",
  "Caudal / anterior deviation",
] as const satisfies readonly EntDiagramId[];

const DRUM: Record<string, { id: EntDiagramId; name: string }> = {
  Both: { id: "drumBoth", name: "Tympanic membranes" },
  Left: { id: "drumLeft", name: "Left tympanic membrane" },
  Right: { id: "drumRight", name: "Right tympanic membrane" },
};

/** Septum findings are kept as one "|"-joined value, since more than one can be true. */
export const septumOf = (s: SpecialtySheet): string[] => (s.septum ?? "").split("|").filter((x) => (SEPTUM as readonly string[]).includes(x));

export function toggleSeptum(s: SpecialtySheet, v: string): string {
  const cur = septumOf(s);
  return SEPTUM.filter((x) => (x === v ? !cur.includes(x) : cur.includes(x))).join("|");
}

const shown = (name: string, on: string | undefined, note: string | undefined) => {
  const n = note?.trim();
  return n ? `${name}: ${n}` : on ? `${name} (see diagram)` : "";
};

/**
 * ENT examination (DigitalRx's ENT tab). The chips choose which diagrams
 * print; `ent/Editor.tsx` draws the form, so fields here only name the data.
 */
export const entExam: SpecialtyForm = {
  id: "ent-exam",
  title: "ENT exam",
  section: "oe",
  specialties: ["ent"],
  lineBase: -100,
  blocks: [
    {
      id: "larynx",
      title: "Laryngeal inlet",
      fields: [
        { id: "larynx", label: "Diagram", kind: "chips", options: ["Show"] },
        { id: "larynxNote", label: "Note", kind: "text" },
      ],
      text: (s) => shown("Laryngeal inlet", s.larynx, s.larynxNote),
    },
    {
      id: "drum",
      title: "Tympanic membrane",
      fields: [
        { id: "drum", label: "Diagram", kind: "chips", options: Object.keys(DRUM) },
        { id: "drumNote", label: "Note", kind: "text" },
      ],
      text: (s) => shown(DRUM[s.drum ?? ""]?.name ?? "Tympanic membrane", s.drum, s.drumNote),
    },
    {
      id: "tonsils",
      title: "Tonsils",
      fields: [
        { id: "tonsils", label: "Diagram", kind: "chips", options: ["Show"] },
        { id: "tonsilsNote", label: "Note", kind: "text" },
      ],
      text: (s) => shown("Tonsils", s.tonsils, s.tonsilsNote),
    },
    {
      id: "septum",
      title: "Nasal septum",
      fields: [
        { id: "septum", label: "Finding", kind: "chips", options: [...SEPTUM] },
        { id: "septumNote", label: "Note", kind: "text" },
      ],
      text: (s) => {
        const bits = [...septumOf(s).map((x) => x.toLowerCase().replace(/^([sc])-/, (_, l: string) => `${l.toUpperCase()}-`)), s.septumNote?.trim()].filter(Boolean);
        return bits.length ? `Nasal septum: ${bits.join(", ")}` : "";
      },
    },
    {
      id: "thyroid",
      title: "Thyroid gland",
      fields: [
        { id: "thyroid", label: "Diagram", kind: "chips", options: ["Show"] },
        { id: "thyroidNote", label: "Note", kind: "text" },
      ],
      text: (s) => shown("Thyroid gland", s.thyroid, s.thyroidNote),
    },
  ],
};

/** Diagrams chosen on a sheet, in form order. */
export function entDiagrams(s: SpecialtySheet | undefined): EntDiagramId[] {
  if (!s) return [];
  return [
    ...(s.larynx ? (["larynx"] as const) : []),
    ...(DRUM[s.drum ?? ""] ? [DRUM[s.drum].id] : []),
    ...(s.tonsils ? (["tonsils"] as const) : []),
    ...(septumOf(s) as EntDiagramId[]),
    ...(s.thyroid ? (["thyroid"] as const) : []),
  ];
}
