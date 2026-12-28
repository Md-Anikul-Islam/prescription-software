import type { RxContentV2, SpecialtySheet } from "../../../content.ts";
import { DIAGRAMS, type DiagramId } from "../diagrams.ts";
import type { EditorSpecialty } from "../doctorSpecialty.ts";
import { formSheet } from "../forms/lines.ts";
import { named, val } from "../forms/text.ts";
import type { FormBlock, SpecialtyForm } from "../forms/types.ts";

/** Marks on one picture. With every picture's fields this stays under the server's MAX_SHEET_KEYS. */
export const MAX_MARKS = 6;
/** Longest text of one mark. The server cuts a field at 500 characters, position included. */
export const MAX_MARK_TEXT = 200;

/** A numbered mark: where it is, in percent of the picture's width and height, and what is there. */
export type Mark = { x: number; y: number; text: string };

type Picture = {
  id: DiagramId;
  /** Other words it is found by in the search box, besides its title. */
  words: string;
  /** Printed width; a narrow column makes it smaller. */
  mm: number;
  /** Doctors who see it first. The others find it under More. */
  first?: readonly EditorSpecialty[];
};

/**
 * In the order they are offered and printed. Pad lines are numbered by place
 * while editing only, so the order can change; the ids are saved and cannot.
 */
export const PICTURES: readonly Picture[] = [
  { id: "coronary", mm: 72, words: "heart cag angiogram stenosis block lad rca lcx", first: ["cardio"] },
  { id: "aorta", mm: 50, words: "heart cabg lima graft angiogram vessel", first: ["cardio", "vascular"] },
  { id: "chest", mm: 60, words: "lung heart x-ray xray cxr rib pleura", first: ["cardio", "paeds", "oncology"] },
  { id: "headDown", mm: 50, words: "baby fetus foetus cephalic vertex obstetric abdomen", first: ["gyne"] },
  { id: "breech", mm: 50, words: "baby fetus foetus obstetric abdomen", first: ["gyne"] },
  { id: "transverse", mm: 50, words: "baby fetus foetus lie obstetric abdomen", first: ["gyne"] },
  { id: "uterus", mm: 65, words: "ovary tube fibroid womb pelvis gynae", first: ["gyne"] },
  { id: "cervix", mm: 42, words: "via colposcopy os gynae", first: ["gyne"] },
  { id: "trunk", mm: 50, words: "quadrant torso stomach belly", first: ["surgery", "paeds", "oncology"] },
  { id: "abdomen", mm: 45, words: "belly stomach nine regions", first: ["surgery", "gyne", "paeds"] },
  { id: "digestive", mm: 52, words: "gi stomach liver gall bladder pancreas intestine bowel appendix oesophagus esophagus", first: ["surgery", "oncology"] },
  { id: "colon", mm: 55, words: "colon intestine caecum sigmoid appendix", first: ["surgery", "oncology"] },
  { id: "rectum", mm: 45, words: "pr bowel anus", first: ["surgery", "oncology"] },
  { id: "analCanal", mm: 65, words: "anus piles haemorrhoid hemorrhoid fissure fistula sphincter", first: ["surgery"] },
  { id: "anus", mm: 40, words: "anus pr piles haemorrhoid hemorrhoid fissure fistula", first: ["surgery"] },
  { id: "kub", mm: 50, words: "kub renal urinary stone urology", first: ["surgery"] },
  { id: "breasts", mm: 65, words: "lump mastitis", first: ["gyne", "breast", "surgery", "oncology"] },
  { id: "eyeFront", mm: 70, words: "cornea iris lens cataract pupil anterior", first: ["eye"] },
  { id: "fundus", mm: 68, words: "eye retina disc macula", first: ["eye", "diabetes", "endocrine"] },
  { id: "spine", mm: 50, words: "back neck vertebra lumbar cervical disc bone", first: ["ortho", "physical", "rheum"] },
  { id: "shoulder", mm: 68, words: "joint bone clavicle humerus scapula arm", first: ["ortho", "physical", "rheum"] },
  { id: "knee", mm: 65, words: "joint bone leg patella meniscus", first: ["ortho", "physical", "rheum"] },
  { id: "hands", mm: 62, words: "finger wrist joint bone thumb", first: ["ortho", "physical", "rheum"] },
  { id: "feet", mm: 52, words: "foot ankle heel toe joint bone", first: ["ortho", "physical", "rheum"] },
  { id: "soles", mm: 48, words: "foot diabetic ulcer plantar heel toe", first: ["diabetes", "endocrine", "vascular"] },
  { id: "brain", mm: 70, words: "head stroke neuro cerebral" },
  { id: "dermatomes", mm: 70, words: "nerve sensory neuro skin", first: ["ortho", "physical"] },
  { id: "body", mm: 60, words: "skin pain burn whole rash", first: ["ortho", "physical", "rheum", "diabetes", "nutrition"] },
  { id: "face", mm: 70, words: "head skin acne rash cheek", first: ["dental"] },
  { id: "arteries", mm: 40, words: "vessel vascular pulse", first: ["vascular", "diabetes"] },
  { id: "legArteries", mm: 40, words: "vessel vascular femoral popliteal dvt", first: ["vascular", "diabetes"] },
  { id: "thyroid", mm: 40, words: "goitre goiter neck nodule", first: ["ent", "endocrine", "surgery"] },
  { id: "larynx", mm: 40, words: "throat vocal cord larynx ent", first: ["ent"] },
  { id: "drumBoth", mm: 62, words: "ear drum eardrum ent perforation", first: ["ent"] },
  { id: "tonsils", mm: 40, words: "throat tonsillitis ent", first: ["ent", "paeds"] },
];

/** Specialties without forms of their own, from the words on the doctor's profile. Every match counts. */
const BY_WORDS: readonly [RegExp, readonly DiagramId[]][] = [
  [/neuro|\bspin/i, ["brain", "dermatomes", "spine"]],
  // "Neurology" also contains "urolog".
  [/(?<!ne)urolog|nephro|kidney|renal/i, ["kub", "abdomen"]],
  [/chest|pulmon|respirat|thorac/i, ["chest"]],
  [/gastro|hepat|liver/i, ["digestive", "abdomen", "colon"]],
  [/derma|skin|plastic|burn/i, ["body", "face", "hands"]],
  [/hand surg/i, ["hands"]],
];

/** Pictures a doctor without a matching specialty sees first. */
const GENERAL: readonly DiagramId[] = ["trunk", "chest", "body"];

/** The doctor's own pictures and those already chosen, then the rest. `words` is the specialty as written on the profile. */
export function offered(specialty: EditorSpecialty | null, s: SpecialtySheet, words = ""): { own: Picture[]; more: Picture[] } {
  const named = BY_WORDS.flatMap(([re, ids]) => (re.test(words) ? ids : []));
  const mine = PICTURES.filter((p) => (specialty && p.first?.includes(specialty)) || named.includes(p.id));
  const top = (p: Picture) => (mine.length ? mine.includes(p) : GENERAL.includes(p.id)) || !!s[p.id];
  return { own: PICTURES.filter(top), more: PICTURES.filter((p) => !top(p)) };
}

/** Pictures found by the title or their other words: every word typed starts one of them. */
export function findPictures(query: string): Picture[] {
  const split = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const typed = split(query);
  if (!typed.length) return [];
  const score = (p: Picture) => {
    const title = split(DIAGRAMS[p.id].title);
    const all = [...title, ...split(p.words)];
    if (!typed.every((q) => all.some((w) => w.startsWith(q)))) return 0;
    return typed.every((q) => title.some((w) => w.startsWith(q))) ? 2 : 1;
  };
  // Those named so come first; the sort keeps the usual order otherwise.
  return PICTURES.filter(score).sort((a, b) => score(b) - score(a));
}

const noteId = (id: DiagramId) => `${id}Note`;
const markId = (id: DiagramId, n: number) => `${id}Mark${n}`;

const percent = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
const MARK = /^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),([\s\S]*)$/;

/** The marks of a picture. Anything that does not read as a mark is left out. */
export function marksOf(s: SpecialtySheet, id: DiagramId): Mark[] {
  return Array.from({ length: MAX_MARKS }, (_, i) => MARK.exec(s[markId(id, i + 1)] ?? "")).flatMap((m) => (m ? [{ x: percent(Number(m[1])), y: percent(Number(m[2])), text: m[3].trim() }] : []));
}

/** The fields that keep these marks, numbered from 1 with no gaps; "" empties the ones left over. */
export function markFields(id: DiagramId, marks: readonly Mark[]): Record<string, string> {
  return Object.fromEntries(
    Array.from({ length: MAX_MARKS }, (_, i) => {
      const m = marks[i];
      return [markId(id, i + 1), m ? `${percent(m.x)},${percent(m.y)},${m.text.trim().slice(0, MAX_MARK_TEXT)}` : ""];
    }),
  );
}

/** Every field of a picture, empty: what taking it off sets. */
export const cleared = (id: DiagramId): Record<string, string> => ({ [id]: "", [noteId(id)]: "", ...markFields(id, []) });

/** "Right dominant; (1) 40% stenosis; (2) mark". Marks keep their numbers, also one without words. */
function wordsOf(s: SpecialtySheet, id: DiagramId): string {
  return [val(s, noteId(id)), ...marksOf(s, id).map((m, i) => (m.text ? `(${i + 1}) ${m.text}` : ""))].filter(Boolean).join("; ");
}

const block = ({ id }: Picture): FormBlock => ({
  id,
  title: DIAGRAMS[id].title,
  fields: [
    { id, label: "Picture", kind: "diagram", diagram: id },
    { id: noteId(id), label: "Note", kind: "text" },
    ...Array.from({ length: MAX_MARKS }, (_, i) => ({ id: markId(id, i + 1), label: `Mark ${i + 1}`, kind: "text" as const })),
  ],
  text: (s) => (s[id] ? named(DIAGRAMS[id].title, wordsOf(s, id) || "see picture") : ""),
});

/** Pictures under On examination, for every doctor: each with a note and numbered marks. `pictures/Editor.tsx` draws the form. */
export const examPictures: SpecialtyForm = {
  id: "exam-pictures",
  title: "Pictures",
  section: "oe",
  specialties: [],
  everyone: true,
  lineBase: -3000,
  blocks: PICTURES.map(block),
};

/** A picture as it prints. `line` is the same in words among the examination lines, for readers without pictures. */
export type Figure = { id: DiagramId; mm?: number; note?: string; marks?: Mark[]; line?: string };

/** The chosen pictures, in order. */
export function pictureFigures(c: Pick<RxContentV2, "specialty">): Figure[] {
  const s = formSheet(c, examPictures);
  return examPictures.blocks.flatMap((b, i) => {
    const { id, mm } = PICTURES[i];
    return s[id] ? [{ id, mm, note: val(s, noteId(id)), marks: marksOf(s, id), line: b.text!(s, "") }] : [];
  });
}

/** The picture with its numbered marks drawn in. Only numbers go into the markup, never typed text. */
export function markedSvg(id: DiagramId, marks: readonly Mark[] = [], mm = 50): string {
  const { svg, w, h } = DIAGRAMS[id];
  if (!marks.length) return svg;
  // About 4 mm across on paper, whatever the drawing's own scale.
  const r = (2 * w) / mm;
  const dots = marks.map((m, i) => {
    const [x, y] = [(percent(m.x) * w) / 100, (percent(m.y) * h) / 100].map((n) => n.toFixed(1));
    return (
      `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="#fff" stroke="#c00" stroke-width="${(r / 4).toFixed(2)}"/>` +
      `<text x="${x}" y="${(Number(y) + r * 0.45).toFixed(1)}" font-size="${(r * 1.3).toFixed(1)}" font-weight="700" font-family="Arial, sans-serif" text-anchor="middle" fill="#c00" stroke="none">${i + 1}</text>`
    );
  });
  return svg.replace(/<\/svg>$/, `${dots.join("")}</svg>`);
}
