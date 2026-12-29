import type { SpecialtySheet } from "../../../content.ts";
import type { SpecialtyForm } from "../forms/types.ts";
import { cleanTeeth, type Quadrant } from "./teeth.ts";

/**
 * Dental charting for On examination: what is found on which tooth. The sheet
 * keeps one field per finding, its teeth with their surfaces or grade:
 * caries → "UR6:MO LL7:D". Each finding is one line on the pad and in print.
 */
export type Finding = {
  id: string;
  label: string;
  /** Drawn on the chart. */
  color: string;
  /** What each tooth can carry: surfaces (several) or a grade (one). */
  detail?: "surfaces" | "grade";
};

export const SURFACES: { id: string; label: string }[] = [
  { id: "M", label: "Mesial" },
  { id: "O", label: "Occlusal / incisal" },
  { id: "D", label: "Distal" },
  { id: "B", label: "Buccal / labial" },
  { id: "L", label: "Lingual / palatal" },
];
export const GRADES = ["I", "II", "III"];

export const FINDINGS: readonly Finding[] = [
  { id: "caries", label: "Caries", color: "#c0392b", detail: "surfaces" },
  { id: "filled", label: "Filled", color: "#2563a8", detail: "surfaces" },
  { id: "fractured", label: "Fractured", color: "#b7600a", detail: "surfaces" },
  { id: "wear", label: "Attrition / abrasion", color: "#8a6d1f", detail: "surfaces" },
  { id: "rootStump", label: "Root stump", color: "#7a3b1d" },
  { id: "missing", label: "Missing", color: "#6b7280" },
  { id: "tender", label: "Tender on percussion", color: "#be185d" },
  { id: "abscess", label: "Periapical abscess", color: "#9f1239" },
  { id: "mobile", label: "Mobile", color: "#7c3aed", detail: "grade" },
  { id: "recession", label: "Gum recession", color: "#db2777" },
  { id: "pocket", label: "Periodontal pocket", color: "#a21caf" },
  { id: "impacted", label: "Impacted", color: "#475569" },
  { id: "rct", label: "Root canal treated", color: "#0f766e" },
  { id: "crown", label: "Crown", color: "#a16207" },
  { id: "bridge", label: "Bridge", color: "#4d7c0f" },
  { id: "implant", label: "Implant", color: "#0369a1" },
];

export type Mark = { tooth: string; detail: string };

export function marksOf(value: string | undefined): Mark[] {
  const by = new Map((value ?? "").split(" ").filter(Boolean).map((m): [string, string] => [m.split(":")[0], m.split(":")[1] ?? ""]));
  return cleanTeeth([...by.keys()]).map((tooth) => ({ tooth, detail: by.get(tooth) ?? "" }));
}

const write = (marks: Mark[]) => marks.map((m) => (m.detail ? `${m.tooth}:${m.detail}` : m.tooth)).join(" ");

/** Every finding of one tooth. */
export const findingsAt = (s: SpecialtySheet, tooth: string): { finding: Finding; detail: string }[] =>
  FINDINGS.flatMap((finding) => marksOf(s[finding.id]).filter((m) => m.tooth === tooth).map((m) => ({ finding, detail: m.detail })));

/** What stays true of a tooth that is not there. */
const WITH_MISSING = new Set(["missing", "bridge", "implant"]);

/**
 * The fields to change when a finding is ticked or unticked on some teeth.
 * A missing tooth has no caries, so ticking one takes the other away.
 */
export function setFinding(s: SpecialtySheet, id: string, teeth: readonly string[], on: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  const without = (f: string) => marksOf(s[f]).filter((m) => !teeth.includes(m.tooth));
  const had = new Map(marksOf(s[id]).map((m) => [m.tooth, m.detail]));
  const order = (list: Mark[]) => marksOf(write(list));
  out[id] = write(on ? order([...without(id), ...teeth.map((tooth) => ({ tooth, detail: had.get(tooth) ?? "" }))]) : without(id));
  if (!on) return out;
  for (const f of FINDINGS) {
    const clash = f.id !== id && (id === "missing" ? !WITH_MISSING.has(f.id) : f.id === "missing" && !WITH_MISSING.has(id));
    if (clash && s[f.id]) out[f.id] = write(without(f.id));
  }
  return out;
}

/** Surfaces toggle one by one, in M O D B L order; a grade replaces the one before. */
export function setDetail(s: SpecialtySheet, finding: Finding, teeth: readonly string[], choice: string, on: boolean): string {
  return write(
    marksOf(s[finding.id]).map((m) => {
      if (!teeth.includes(m.tooth)) return m;
      if (finding.detail === "grade") return { ...m, detail: on ? choice : "" };
      return { ...m, detail: SURFACES.filter((x) => (x.id === choice ? on : m.detail.includes(x.id))).map((x) => x.id).join("") };
    }),
  );
}

export const hasDetail = (finding: Finding, detail: string, choice: string) => (finding.detail === "grade" ? detail === choice : detail.includes(choice));

/** "Caries: MO (UR6); D (LL7)", teeth with the same surfaces together. */
export function findingText(f: Finding, s: SpecialtySheet): string {
  const by = new Map<string, string[]>();
  for (const m of marksOf(s[f.id])) by.set(m.detail, [...(by.get(m.detail) ?? []), m.tooth]);
  const parts = [...by].map(([detail, teeth]) => [detail && (f.detail === "grade" ? `grade ${detail}` : detail), `(${teeth.join(" ")})`].filter(Boolean).join(" "));
  if (!parts.length) return "";
  return by.size === 1 && by.has("") ? `${f.label} ${parts[0]}` : `${f.label}: ${parts.join("; ")}`;
}

const FDI: Record<Quadrant, [number, number]> = { UR: [1, 5], UL: [2, 6], LL: [3, 7], LR: [4, 8] };

/** ISO 3950 (FDI) number: UR6 → "16", LLC → "73". */
export function fdi(tooth: string): string {
  const baby = "ABCDE".indexOf(tooth[2]);
  const [adult, child] = FDI[tooth.slice(0, 2) as Quadrant];
  return baby < 0 ? `${adult}${tooth[2]}` : `${child}${baby + 1}`;
}

export const dentalChart: SpecialtyForm = {
  id: "dental-chart",
  title: "Dental chart",
  section: "oe",
  specialties: ["dental"],
  lineBase: -560,
  blocks: FINDINGS.map((f) => ({ id: f.id, title: f.label, fields: [{ id: f.id, label: f.label, kind: "text" as const }], text: (s) => findingText(f, s) })),
};
