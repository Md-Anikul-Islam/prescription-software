import type { SpecialtySheet } from "../../../content.ts";
import type { FormBlock, SpecialtyForm } from "../forms/types.ts";

const PRESENT = ["Present", "Absent"];
const v = (s: SpecialtySheet, k: string) => s[k]?.trim() ?? "";
const join = (...bits: (string | false)[]) => bits.filter(Boolean).join(", ");
/** Exam lines name their block, since O/E prints without sub-headings. */
const named = (title: string, body: string) => (body ? `${title}: ${body}` : "");
const pair = (label: string, value: string, extra = "") => value && `${label} ${value}${extra}`;
const noted = (label: string, value: string, note: string) => (value || note) && [label, value, note && (value ? `(${note})` : note)].filter(Boolean).join(" ");

/** "FHS present (140 bpm)"; a rate alone means it was heard. */
function fhs(label: string, state: string, rate: string): string {
  if (!state && !rate) return "";
  if (state === "Absent") return `${label} absent`;
  return `${label} present${rate ? ` (${rate} bpm)` : ""}`;
}

const blocks: FormBlock[] = [
  {
    id: "paPregnancy",
    title: "Per abdomen (pregnancy)",
    fields: [
      { id: "sfh", label: "SFH", kind: "text", placeholder: "e.g. 28 weeks" },
      { id: "fm", label: "Foetal movement", kind: "chips", options: PRESENT, free: true },
      { id: "fhs1", label: "FHS, baby 1", kind: "chips", options: PRESENT },
      { id: "fhs1Rate", label: "FHS rate, baby 1", kind: "number", unit: "bpm" },
      { id: "fhs2", label: "FHS, baby 2", kind: "chips", options: PRESENT },
      { id: "fhs2Rate", label: "FHS rate, baby 2", kind: "number", unit: "bpm" },
      { id: "presentation", label: "Presentation", kind: "chips", options: ["Cephalic", "Breech", "Transverse", "Oblique"], free: true },
    ],
    text: (s) => {
      const twins = !!(v(s, "fhs2") || v(s, "fhs2Rate"));
      return named(
        "Per abdomen",
        join(
          pair("SFH", v(s, "sfh")),
          pair("FM", v(s, "fm").toLowerCase()),
          fhs(twins ? "FHS baby 1" : "FHS", v(s, "fhs1"), v(s, "fhs1Rate")),
          fhs("FHS baby 2", v(s, "fhs2"), v(s, "fhs2Rate")),
          pair("presentation", v(s, "presentation").toLowerCase()),
        ),
      );
    },
  },
  {
    id: "pvPregnancy",
    title: "Per vaginal (pregnancy)",
    fields: [
      { id: "os", label: "Os", kind: "text", placeholder: "e.g. 3 cm" },
      { id: "cervix", label: "Cervix", kind: "text" },
      { id: "effacement", label: "Effacement", kind: "text", placeholder: "e.g. 50%" },
      { id: "station", label: "Station", kind: "text", placeholder: "e.g. -1" },
      { id: "membranes", label: "Membranes", kind: "chips", options: ["Intact", "Ruptured"], free: true },
      { id: "show", label: "Show", kind: "chips", options: PRESENT },
    ],
    text: (s) =>
      named(
        "Per vaginal",
        join(
          pair("os", v(s, "os")),
          pair("cervix", v(s, "cervix")),
          pair("effacement", v(s, "effacement")),
          pair("station", v(s, "station")),
          pair("membranes", v(s, "membranes").toLowerCase()),
          pair("show", v(s, "show").toLowerCase()),
        ),
      ),
  },
  {
    id: "paGynae",
    title: "Per abdomen (gynae)",
    fields: [
      { id: "paNad", label: "NAD", kind: "chips", options: ["Yes"] },
      { id: "paUterus", label: "Uterus", kind: "text", placeholder: "e.g. 14 weeks size" },
      { id: "paUterusNote", label: "Uterus note", kind: "text" },
      { id: "lump", label: "Lump", kind: "text" },
    ],
    text: (s) => named("Per abdomen (gynae)", join(v(s, "paNad") && "NAD", noted("uterus", v(s, "paUterus"), v(s, "paUterusNote")), pair("lump", v(s, "lump")))),
  },
  {
    id: "pvGynae",
    title: "Per vaginal and speculum",
    fields: [
      { id: "pvNad", label: "Inspection NAD", kind: "chips", options: ["Yes"] },
      { id: "speculum", label: "Cervix (per speculum)", kind: "text" },
    ],
    text: (s) => named("Per vaginal", join(v(s, "pvNad") && "inspection NAD", pair("cervix on speculum", v(s, "speculum")))),
  },
  {
    id: "bimanual",
    title: "Bimanual",
    fields: [
      { id: "bmUterus", label: "Uterus", kind: "text", placeholder: "e.g. 8 weeks size" },
      { id: "bmUterusNote", label: "Uterus note", kind: "text" },
      { id: "fornices", label: "Fornices", kind: "text", placeholder: "e.g. free" },
      { id: "cmt", label: "Cervical motion tenderness", kind: "chips", options: ["Positive", "Negative"] },
      { id: "bleeding", label: "Bleeding", kind: "chips", options: PRESENT },
    ],
    text: (s) =>
      named(
        "Bimanual",
        join(
          noted("uterus", v(s, "bmUterus"), v(s, "bmUterusNote")),
          pair("fornices", v(s, "fornices")),
          pair("CMT", v(s, "cmt").toLowerCase()),
          pair("bleeding", v(s, "bleeding").toLowerCase()),
        ),
      ),
  },
  {
    id: "wound",
    title: "Abdominal wound",
    fields: [
      { id: "wound", label: "Wound", kind: "chips", options: ["Healthy", "Infected"] },
      { id: "woundNote", label: "Wound note", kind: "text" },
    ],
    text: (s) => named("Abdominal wound", join(v(s, "wound").toLowerCase(), v(s, "woundNote"))),
  },
  {
    id: "others",
    title: "Others",
    fields: [
      { id: "thyroid", label: "Thyroid", kind: "text" },
      { id: "breasts", label: "Breasts", kind: "text" },
      { id: "heart", label: "Heart", kind: "text" },
      { id: "lungs", label: "Lungs", kind: "text" },
    ],
  },
];

/** Gynae and obstetric examination (DigitalRx's Gyne Examination and Others tabs). */
export const gyneExam: SpecialtyForm = { id: "gyne-exam", title: "Gynae exam", section: "oe", specialties: ["gyne"], lineBase: -200, blocks };
