import type { SpecialtySheet } from "../../../content.ts";
import { join, num, val } from "../forms/text.ts";
import type { FormBlock, SpecialtyForm } from "../forms/types.ts";

/** DigitalRx's cancer types. */
const CANCERS = [
  "Breast", "Lung", "Colorectal", "Stomach", "Esophageal", "Liver", "Pancreatic", "Head and neck", "Thyroid", "Cervical",
  "Ovarian", "Endometrial", "Uterine carcinoma", "Uterine sarcoma", "Vulvar", "Vaginal", "Fallopian tube",
  "Gestational trophoblastic neoplasia", "Prostate", "Bladder", "Kidney", "Melanoma",
] as const;

/** "Breast cancer"; "Melanoma" already says it. */
const cancerName = (c: string) => (c && !/cancer|carcinoma|sarcoma|melanoma|neoplasia|lymphoma|leuk/i.test(c) ? `${c} cancer` : c);

const codes = (s: string) => s.split(" ");
type Tnm = { t: readonly string[]; n: readonly string[]; m: readonly string[] };
const GENERAL: Tnm = { t: codes("TX T0 Tis T1 T2 T3 T4"), n: codes("NX N0 N1 N2 N3"), m: codes("M0 M1") };
/** Codes DigitalRx lists for a cancer. Others get the general ones, and any code can be typed. */
const TNM: Record<string, Tnm> = {
  Prostate: { t: codes("TX T0 T1 T1a T1b T1c T2 T2a T2b T2c T3 T3a T3b T4"), n: codes("NX N0 N1"), m: codes("M0 M1 M1a M1b M1c") },
  Kidney: { t: codes("TX T0 T1 T1a T1b T2 T2a T2b T3 T3a T3b T3c T4"), n: codes("NX N0 N1"), m: codes("M0 M1") },
  Bladder: { t: codes("TX T0 Ta Tis T1 T2 T2a T2b T3 T3a T3b T4 T4a T4b"), n: codes("NX N0 N1 N2 N3"), m: codes("M0 M1 M1a M1b") },
  Cervical: { t: codes("TX T0 T1 T1a T1a1 T1a2 T1b T1b1 T1b2 T2 T2a T2a1 T2a2 T2b T3 T3a T3b T4"), n: codes("NX N0 N0(i+) N1"), m: codes("M0 M1") },
  Ovarian: { t: codes("TX T0 T1 T1a T1b T1c T1c1 T1c2 T1c3 T2 T2a T2b T3 T3a T3b T3c"), n: codes("NX N0 N0(i+) N1 N1a N1b"), m: codes("M0 M1 M1a M1b") },
  "Uterine carcinoma": { t: codes("TX T0 Tis T1 T1a T1b T2 T3 T3a T3b T4"), n: codes("NX N0 N0(i+) N1 N1mi N1a N2 N2mi N2a"), m: codes("M0 M1") },
  "Uterine sarcoma": { t: codes("TX T0 T1 T1a T1b T2 T2a T2b T3 T3a T3b T4"), n: codes("NX N0 N0(i+) N1"), m: codes("M0 M1") },
};
const tnmOf = (s: SpecialtySheet) => TNM[val(s, "cancer")] ?? GENERAL;

/** The letter written before T: c, p, or y after treatment. */
const PREFIX: Record<string, string> = { Clinical: "c", Pathological: "p", "Clinical after treatment": "yc", "Pathological after treatment": "yp" };

/** "ypT2N1M0": one prefix for the whole code, also when it was typed with the T. */
export function tnmCode(s: SpecialtySheet): string {
  const code = ["t", "n", "m"].map((k) => val(s, k).replace(/^(yc|yp|c|p|y)(?=[TNM])/i, "")).join("");
  return code && (PREFIX[val(s, "classification")] ?? "") + code;
}

const STAGES = codes("0 I IA IB IC II IIA IIB IIC III IIIA IIIB IIIC IV IVA IVB IVC");

const stage = (id: "ajcc" | "figo", system: string, editions: string[]): FormBlock => ({
  id,
  title: `${system} stage`,
  fields: [
    { id: `${id}Stage`, label: "Stage", kind: "pick", options: STAGES },
    { id: `${id}Edition`, label: "Edition", kind: "pick", options: editions },
  ],
  text: (s) => {
    const v = val(s, `${id}Stage`).replace(/^stage\s+/i, "");
    return v && join([`${system} stage ${v}`, val(s, `${id}Edition`) && `(${val(s, `${id}Edition`)})`], " ");
  },
});

/** "ER positive (80%)" */
const receptor = (s: SpecialtySheet, id: "er" | "pr", name: string) => {
  const pct = val(s, `${id}Percent`);
  const v = join([val(s, id).toLowerCase(), pct && (val(s, id) ? `(${pct}%)` : `${pct}%`)], " ");
  return v && `${name} ${v}`;
};

const GLEASON = ["3", "4", "5"];

/**
 * Cancer staging in Diagnosis (DigitalRx's TNM, AJCC and FIGO staging). The
 * doctor chooses the stage: it is not worked out from T, N and M, because the
 * tables differ by cancer and edition.
 */
export const oncologyStaging: SpecialtyForm = {
  id: "oncology-staging",
  title: "Cancer staging",
  section: "dx",
  specialties: ["oncology", "breast"],
  lineBase: -660,
  collapsed: true,
  blocks: [
    {
      id: "tnm",
      title: "Cancer and TNM",
      fields: [
        { id: "cancer", label: "Cancer", kind: "pick", options: CANCERS },
        { id: "classification", label: "Classification", kind: "pick", options: Object.keys(PREFIX) },
        { id: "grade", label: "Grade", kind: "pick", options: codes("GX G1 G2 G3 G4") },
        { id: "t", label: "T", kind: "pick", optionsFor: (s) => tnmOf(s).t },
        { id: "n", label: "N", kind: "pick", optionsFor: (s) => tnmOf(s).n },
        { id: "m", label: "M", kind: "pick", optionsFor: (s) => tnmOf(s).m },
      ],
      text: (s) => join([cancerName(val(s, "cancer")), tnmCode(s), val(s, "grade")]),
    },
    {
      id: "prostate",
      title: "PSA and Gleason",
      shown: (s) => val(s, "cancer").toLowerCase() === "prostate",
      fields: [
        { id: "psa", label: "PSA", kind: "number", unit: "ng/mL" },
        { id: "gleason1", label: "Gleason, primary", kind: "chips", options: GLEASON },
        { id: "gleason2", label: "Gleason, secondary", kind: "chips", options: GLEASON },
        { id: "gradeGroup", label: "Grade group", kind: "chips", options: ["1", "2", "3", "4", "5"] },
      ],
      hint: (s) => (!val(s, "gleason1") !== !val(s, "gleason2") ? "Choose both Gleason grades to print the score." : ""),
      text: (s) => {
        const [a, b] = [num(s, "gleason1"), num(s, "gleason2")];
        return join([val(s, "psa") && `PSA ${val(s, "psa")} ng/mL`, a > 0 && b > 0 && `Gleason ${a + b} (${a} + ${b})`, val(s, "gradeGroup") && `grade group ${val(s, "gradeGroup")}`]);
      },
    },
    {
      id: "receptors",
      title: "Receptors (ER, PR, HER2)",
      shown: (s) => val(s, "cancer").toLowerCase() === "breast",
      fields: [
        { id: "er", label: "ER", kind: "chips", options: ["Positive", "Negative"], row: "ER" },
        { id: "erPercent", label: "%", kind: "number", row: "ER" },
        { id: "pr", label: "PR", kind: "chips", options: ["Positive", "Negative"], row: "PR" },
        { id: "prPercent", label: "%", kind: "number", row: "PR" },
        { id: "her2", label: "HER2 (IHC)", kind: "chips", options: ["0", "1+", "2+", "3+"] },
        { id: "her2Ish", label: "HER2 FISH", kind: "chips", options: ["Amplified", "Not amplified"] },
        { id: "ki67", label: "Ki-67", kind: "number", unit: "%" },
      ],
      hint: (s) => (val(s, "her2") === "2+" && !val(s, "her2Ish") ? "HER2 2+ is equivocal: add the FISH result when it is back." : ""),
      text: (s) =>
        join([
          receptor(s, "er", "ER"),
          receptor(s, "pr", "PR"),
          val(s, "her2") && `HER2 ${val(s, "her2")}`,
          val(s, "her2Ish") && `HER2 FISH ${val(s, "her2Ish").toLowerCase()}`,
          val(s, "ki67") && `Ki-67 ${val(s, "ki67")}%`,
        ]),
    },
    stage("ajcc", "AJCC", ["8th edition", "7th edition"]),
    stage("figo", "FIGO", ["2023", "2021", "2018", "2014"]),
  ],
};
