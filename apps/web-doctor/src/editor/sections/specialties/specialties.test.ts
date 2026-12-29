import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { cleanTeeth, splitTeeth, teethCross, teethParts, toggleTooth, withTeeth } from "./dentistry/teeth.ts";
import { editorSpecialty } from "./doctorSpecialty.ts";
import { entDiagrams, entExam, toggleSeptum } from "./ent/exam.ts";
import { cardiacExam, cha2ds2Vasc } from "./cardiology/forms.ts";
import { childExam } from "./paediatrics/forms.ts";
import { perSizeDose } from "./oncology/dose.ts";
import { breastExam } from "./breast/forms.ts";
import { targetHeight } from "./endocrinology/forms.ts";
import { eyeExam } from "./eye/forms.ts";
import { cleanPower, eyeGlassForm, glassTable, glassWarnings, nearPower, powerOptions, transposed } from "./eye/glass.ts";
import { dentalChart, fdi, FINDINGS, setDetail, setFinding } from "./dentistry/chart.ts";
import { emptyContent, upgradeContent } from "../../content.ts";
import { dailyEnergy } from "../dietChart/goals.ts";
import { DIET_SAMPLES, FOODS } from "../dietChart/foods.ts";
import { formatDiet } from "../dietChart/format.ts";
import { newDietItem } from "../dietChart/model.ts";
import { physioText } from "../physiotherapy/format.ts";
import { countForms, EXAM_FORM_IDS, figures, formAtLine, formDiagrams, formLines, formsFor, dropVisitFields, SPECIALTY_FORMS, staleResults, type FormPatient } from "./forms/index.ts";
import { toggleMulti, withoutRepeat } from "./forms/text.ts";
import { carboplatin, oncologyExam, oncologyHistory } from "./oncology/forms.ts";
import { oncologyStaging, tnmCode } from "./oncology/staging.ts";
import { oncologyTreatment, treatmentDrugs } from "./oncology/treatment.ts";
import { asdas, rheumatologyExam } from "./rheumatology/forms.ts";
import { eddText, FROM_LMP, FROM_USG, gyneHistory } from "./gynecology/history.ts";
import { gyneExam } from "./gynecology/exam.ts";
import { DIAGRAMS } from "./diagrams.ts";
import { cleared, examPictures, findPictures, markedSvg, markFields, marksOf, MAX_MARK_TEXT, MAX_MARKS, offered, pictureFigures, PICTURES } from "./pictures/pictures.ts";

const TODAY = "2026-12-21";
const texts = (form: typeof entExam, sheet: Record<string, string>) => formLines({ specialty: { [form.id]: sheet } }, form, TODAY).map((l) => l.text);

describe("doctor's specialty", () => {
  it("reads the ways a specialty is written", () => {
    const cases: Record<string, string | null> = {
      dentistry: "dental", Dentist: "dental", Orthodontist: "dental", "Oral & Maxillofacial Surgery": "dental",
      ent: "ent", "E.N.T": "ent", "ENT & Head Neck Surgery": "ent", Otolaryngologist: "ent",
      orthopedics: "ortho", "Orthopaedic surgeon": "ortho",
      gynecology: "gyne", GynecologySurgery: "gyne", "Gynae & Obs": "gyne", Obstetrics: "gyne",
      general: null, Gastroenterology: null, "": null,
      "Breast surgeon": "breast", Ophthalmology: "eye", "Eye specialist": "eye", Oncology: "oncology", "Surgical oncology": "oncology",
      cardiology: "cardio", "Cardiovascular surgery": "cardio", "Vascular Surgery": "vascular",
      Diabetology: "diabetes", "Diabetes & Endocrinology": "endocrine",
      Pediatrics: "paeds", "Paediatric surgery": "paeds", Rheumatology: "rheum",
      Surgery: "surgery", "General Surgery": "surgery", "Laparoscopic surgeon": "surgery", "Physical Medicine": "physical", "Physical medicine & rheumatology": "physical", Physiotherapist: "physical", Nutritionist: "nutrition", Dietician: "nutrition", Neurosurgery: null, "Plastic surgery": null,
    };
    for (const [s, want] of Object.entries(cases)) assert.equal(editorSpecialty(s), want, s);
  });
});

describe("teeth", () => {
  it("toggles, and drops what is not a tooth", () => {
    assert.deepEqual(toggleTooth(undefined, "UR6"), ["UR6"]);
    assert.equal(toggleTooth(["UR6"], "UR6"), undefined);
    assert.deepEqual(cleanTeeth(["LL7", "UR6", "UR9", "UR6", "ULA"]), ["UR6", "ULA", "LL7"]);
  });

  it("draws each quadrant in chart order: 8 to 1 on the patient's right, 1 to 8 on the left", () => {
    assert.deepEqual(teethCross(["UR1", "UR6", "UL1", "UL6", "LLC"]), { UR: "6 1", UL: "1 6", LR: "", LL: "C" });
  });

  it("survives the trip through text", () => {
    const line = `${withTeeth("Dental caries", ["LL7", "UR6"])}, 2 days`;
    assert.equal(line, "Dental caries (UR6 LL7), 2 days");
    assert.deepEqual(splitTeeth(line), { before: "Dental caries ", teeth: ["UR6", "LL7"], after: ", 2 days" });
    assert.equal(splitTeeth("Knee pain (left)"), null);
  });
});

describe("ENT examination", () => {
  it("prints notes and the chosen diagrams", () => {
    const s = { drum: "Left", drumNote: "perforated", tonsils: "Show", septum: toggleSeptum({ septum: "S-shaped deviation" }, "Septal spur") };
    assert.deepEqual(texts(entExam, s), ["Left tympanic membrane: perforated", "Tonsils (see diagram)", "Nasal septum: septal spur, S-shaped deviation"]);
    assert.deepEqual(entDiagrams(s), ["drumLeft", "tonsils", "Septal spur", "S-shaped deviation"]);
  });
});

describe("gynae", () => {
  it("shows an EDD only when asked, from the LMP or the USG", () => {
    assert.equal(eddText({ lmp: "2026-09-14" }, TODAY), "");
    assert.equal(eddText({ lmp: "2026-09-14", eddFrom: FROM_LMP }, TODAY), "EDD 21/06/2027, POG 14 w 0 d");
    assert.equal(eddText({ lmp: "2026-01-01", eddFrom: FROM_USG, edd: "2027-06-21" }, TODAY), "EDD 21/06/2027 by USG, POG 14 w 0 d");
  });

  it("writes one line per part of the history", () => {
    assert.deepEqual(texts(gyneHistory, { mc: "Regular", mp: "4-5", cycleDays: "28", lmp: "2026-12-01", gravida: "2nd", para: "1+0" }), [
      "MC regular, period 4-5 days, cycle 28 days, LMP 01/12/2026",
      "2nd gravida, para 1+0",
    ]);
  });

  it("names baby 1 and 2 only for twins, and never gives a rate to an absent heart sound", () => {
    assert.deepEqual(texts(gyneExam, { sfh: "28 weeks", fhs1: "Present", fhs1Rate: "140" }), ["Per abdomen: SFH 28 weeks, FHS present (140 bpm)"]);
    assert.deepEqual(texts(gyneExam, { fhs1Rate: "140", fhs2: "Absent", fhs2Rate: "120" }), ["Per abdomen: FHS baby 1 present (140 bpm), FHS baby 2 absent"]);
  });
});

describe("forms", () => {
  it("fit the server's limit of fields a sheet and never share a pad line index", async () => {
    const api = await readFile(new URL("../../../../../api/src/prescriptions/content.ts", import.meta.url), "utf8");
    const limit = Number(/MAX_SHEET_KEYS = (\d+)/.exec(api)?.[1]);
    assert.ok(limit > 0);
    const seen = new Set<number>();
    for (const f of SPECIALTY_FORMS) {
      const ids = f.blocks.flatMap((b) => b.fields.map((x) => x.id));
      assert.ok(ids.length <= limit, `${f.id}: ${ids.length}`);
      assert.equal(new Set(ids).size, ids.length, `${f.id} repeats a field`);
      f.blocks.forEach((_, i) => {
        assert.ok(!seen.has(f.lineBase - i));
        seen.add(f.lineBase - i);
        assert.equal(formAtLine(f.section, f.lineBase - i), f);
      });
    }
    assert.equal(formAtLine("oe", -1), undefined); // the vitals line
    assert.equal(formAtLine("oe", 0), undefined);
  });

  it("are offered to their own doctor, or when one is already written", () => {
    assert.deepEqual(formsFor("oe", "ent", {}), [entExam, examPictures]);
    assert.deepEqual(formsFor("oe", null, {}), [examPictures]);
    assert.deepEqual(formsFor("hx", null, {}), []);
    assert.deepEqual(formsFor("oe", null, { specialty: { "gyne-exam": { sfh: "28" } } }), [gyneExam, examPictures]);
    assert.deepEqual(formsFor("oe", "surgery", {}).map((f) => f.id), ["breast-exam", "surgery-exam", "exam-pictures"]);
    assert.equal(countForms("hx", { specialty: { "gyne-history": { mc: "Regular" } } }), 1);
  });
});

describe("pictures", () => {
  const marks = [{ x: 62.04, y: 31, text: "40% stenosis, mid LAD" }, { x: 12, y: 55, text: "" }, { x: 20, y: 70, text: "70%, distal RCA" }];
  const sheet = { coronary: "Show", coronaryNote: "Right dominant", ...markFields("coronary", marks) };

  it("keeps marks in order, commas included, and skips what is not a mark", () => {
    assert.deepEqual(marksOf(sheet, "coronary"), [{ x: 62, y: 31, text: "40% stenosis, mid LAD" }, { x: 12, y: 55, text: "" }, { x: 20, y: 70, text: "70%, distal RCA" }]);
    assert.deepEqual(marksOf({ coronaryMark1: "x", coronaryMark2: "400,-5,a", coronaryMark3: "400,5,a" }, "coronary"), [{ x: 100, y: 5, text: "a" }]);
  });

  it("moves later marks up and leaves nothing behind", () => {
    const after = markFields("coronary", marks.slice(1));
    assert.equal(after.coronaryMark1, "12,55,");
    assert.equal(after.coronaryMark3, "");
    assert.ok(examPictures.blocks[0].fields.every((f) => cleared("coronary")[f.id] === ""));
  });

  it("writes the note and marks in words, with the numbers on the picture", () => {
    assert.deepEqual(texts(examPictures, sheet), ["Coronary arteries: Right dominant; (1) 40% stenosis, mid LAD; (3) 70%, distal RCA"]);
    assert.deepEqual(texts(examPictures, { chest: "Show" }), ["Chest and lungs: see picture"]);
    assert.deepEqual(texts(examPictures, { chestNote: "left behind" }), []);
  });

  it("prints each chosen picture once, with its line for readers without pictures", () => {
    const c = { specialty: { "exam-pictures": { ...sheet, abdomen: "Show" }, "surgery-exam": { abdomenDiagram: "Show" } } };
    assert.deepEqual(pictureFigures(c).map((f) => [f.id, f.line]), [["coronary", texts(examPictures, sheet)[0]], ["abdomen", "Abdomen: see picture"]]);
    assert.deepEqual(formDiagrams(c), ["abdomen"]);
  });

  it("never puts typed text into the picture", () => {
    const svg = markedSvg("coronary", [{ x: 10, y: 10, text: "<script>" }]);
    assert.ok(svg.includes("<circle") && svg.endsWith("</svg>") && !svg.includes("script"));
    assert.equal(markedSvg("coronary"), DIAGRAMS.coronary.svg);
  });

  it("fits a full mark in one server field", async () => {
    const api = await readFile(new URL("../../../../../api/src/prescriptions/content.ts", import.meta.url), "utf8");
    const limit = Number(/MAX_TEXT = (\d+)/.exec(api)?.[1]);
    const long = markFields("coronary", Array.from({ length: MAX_MARKS + 2 }, () => ({ x: 99.9, y: 99.9, text: "a".repeat(900) })));
    assert.equal(Object.keys(long).length, MAX_MARKS);
    assert.ok(MAX_MARK_TEXT < limit && Object.values(long).every((v) => v.length <= limit));
  });

  it("shows a doctor's own pictures first, and every picture somewhere", () => {
    assert.deepEqual(offered("cardio", {}).own.map((p) => p.id), ["coronary", "aorta", "chest"]);
    assert.deepEqual(offered(null, { fundus: "Show" }).own.map((p) => p.id), ["chest", "trunk", "fundus", "body"]);
    const first = (s: string) => offered(editorSpecialty(s), {}, s).own.map((p) => p.id);
    assert.deepEqual(first("Neurology"), ["spine", "brain", "dermatomes"]);
    assert.deepEqual(first("Urology"), ["abdomen", "kub"]);
    assert.deepEqual(first("Gynae & Obs"), ["headDown", "breech", "transverse", "uterus", "cervix", "abdomen", "breasts"]);
    assert.deepEqual(first("Orthopaedic surgeon"), ["spine", "shoulder", "knee", "hands", "feet", "dermatomes", "body"]);
    assert.deepEqual(first("Skin & VD"), ["hands", "body", "face"]);
    assert.deepEqual(first("Medicine"), ["chest", "trunk", "body"]);
    const { own, more } = offered("eye", {});
    assert.equal(own.length + more.length, PICTURES.length);
  });

  it("finds pictures by title first, then by other words", () => {
    const ids = (q: string) => findPictures(q).map((p) => p.id);
    assert.deepEqual(ids("Knee"), ["knee"]);
    assert.deepEqual(ids("heart"), ["coronary", "aorta", "chest"]);
    assert.deepEqual(ids("eye"), ["eyeFront", "fundus"]);
    assert.deepEqual(ids("preg br"), ["breech"]);
    assert.equal(ids("leg")[0], "legArteries");
    assert.deepEqual([ids("  "), ids("zzz")], [[], []]);
    for (const { id } of PICTURES) assert.ok(ids(DIAGRAMS[id].title).includes(id), id);
  });

  it("draws every picture inside its own size", () => {
    for (const { id } of PICTURES) assert.ok(DIAGRAMS[id].svg.includes(`viewBox="0 0 ${DIAGRAMS[id].w} ${DIAGRAMS[id].h}"`), id);
  });
});

describe("breast", () => {
  const lump = { lump1side: "Left", lump1position: "UOQ|LOQ", lump1size: "2", lump1consistency: "Firm" };
  it("writes one lump plainly and numbers several", () => {
    assert.deepEqual(texts(breastExam, lump), ["Breast lump: left, UOQ, LOQ, 2 cm, firm"]);
    assert.deepEqual(texts(breastExam, { ...lump, lump3side: "Right", lump3skin: "Dimpling" }), ["Breast lump: (1) left, UOQ, LOQ, 2 cm, firm; (2) right, overlying skin dimpling"]);
  });
  it("moves later lumps up when one is removed", () => {
    const s = { ...lump, lump2side: "Right", lump2size: "3" };
    const after = Object.fromEntries(Object.entries({ ...s, ...withoutRepeat(breastExam.blocks[0].fields, s, 1) }).filter(([, v]) => v));
    assert.deepEqual(after, { lump1side: "Right", lump1size: "3" });
  });
  it("keeps the two sides apart, and prints a ticked diagram", () => {
    const s = { nippleR: toggleMulti("Crack", "Retraction", ["Retraction", "Erosion", "Crack"]), nodesL: "Apical", nodeCountL: "2", diagram: "Show" };
    assert.deepEqual(texts(breastExam, s), ["Nipple-areola: right retraction, crack", "Axillary nodes: left apical, number 2", "Breasts: see diagram"]);
    assert.deepEqual(formDiagrams({ specialty: { "breast-exam": s } }), ["breasts"]);
  });
});

describe("eye", () => {
  it("compares the eyes finding by finding, and leaves out what is empty", () => {
    assert.deepEqual(texts(eyeExam, { vaR: "6/9", vaL: "6/6", iopL: "18", lensR: "PSC" }), ["Vision: VA R 6/9, L 6/6; IOP L 18 mmHg", "Anterior segment: Lens R PSC"]);
  });
  it("always prints the sign of a lens power", () => {
    assert.deepEqual(["1.5", "-2", "+0.75", "0", "plano", "", "− 1.25 D"].map(cleanPower), ["+1.50", "-2.00", "+0.75", "0.00", "Plano", "", "-1.25"]);
    assert.deepEqual(texts(eyeGlassForm, { sphR: "-1.25", cylR: "-0.50", axisR: "90", sphL: "Plano", addR: "+2.00", pd: "62", lensType: "Bifocal|Tinted" }), [
      "R SPH -1.25 D, CYL -0.50 D, axis 90°, add +2.00 D; L SPH Plano",
      "PD 62 mm",
      "Lens: Bifocal, Tinted",
    ]);
  });
  it("prints the powers as a table, with add and prism only when used", () => {
    assert.deepEqual(glassTable({ sphR: "-1.25" }), { heads: ["", "SPH (D)", "CYL (D)", "Axis (°)", "V/A"], rows: [["R", "-1.25", "-", "-", "-"], ["L", "-", "-", "-", "-"]] });
    assert.equal(glassTable({ prismL: "2", baseL: "In" })?.rows[1][4], "2 base in");
    assert.equal(glassTable({ pd: "62" }), null);
  });
  it("transposes to the same lens, and back", () => {
    const s = { sphR: "-1.00", cylR: "-0.50", axisR: "180" };
    const t = transposed(s);
    assert.deepEqual(t, { sphR: "-1.50", cylR: "+0.50", axisR: "90" });
    assert.deepEqual(transposed(t), { sphR: "-1.00", cylR: "-0.50", axisR: "180" });
    assert.deepEqual(transposed({ sphR: "-1.00" }), {});
  });
  it("warns about what an optician would send back", () => {
    assert.deepEqual(glassWarnings({ sphR: "-1.00", cylR: "-0.50", axisR: "90", pd: "62" }), []);
    assert.deepEqual(glassWarnings({ cylR: "-0.50", axisL: "90", sphL: "-1.10" }), ["Right: CYL needs an axis.", "Left: axis without a CYL.", "Left: SPH is not a quarter step."]);
    assert.equal(nearPower({ sphR: "-1.25", addR: "+2.00", sphL: "Plano", addL: "+2.00" }), "Near SPH: R +0.75, L +2.00 D");
  });
  it("offers both signs for typed digits", () => {
    assert.deepEqual(powerOptions(20)("1.2").map((o) => o.value), ["-1.25", "+1.25"]);
    assert.ok(powerOptions(20)("-12").every((o) => o.value.startsWith("-12")));
  });
  it("moves glasses written in the eye examination to their own section", () => {
    const old = { ...emptyContent(), specialty: { "eye-exam": { vaR: "6/9", sphR: "-1.25", gvaR: "6/6", add: "+2.00", glassesNote: "Constant" } } };
    assert.deepEqual(upgradeContent(old).specialty, { "eye-exam": { vaR: "6/9" }, "eye-glass": { sphR: "-1.25", vaR: "6/6", addR: "+2.00", addL: "+2.00", remarks: "Constant" } });
  });
});

describe("oncology", () => {
  const man: FormPatient = { ageYears: 60, sex: "male", weightKg: 72, heightCm: 170 };
  const s = { targetAuc: "5", creatinine: "1" };
  it("works out carboplatin by Calvert with Cockcroft-Gault", () => {
    // CrCl (140 - 60) × 72 / 72 = 80; 5 × (80 + 25) = 525. A woman: 68, so 465.
    assert.match(carboplatin(s, man).value, /^525 mg \(AUC 5, CrCl 80 mL\/min,/);
    assert.match(carboplatin(s, { ...man, sex: "female" }).value, /^465 mg/);
  });
  it("caps the clearance at 125, and gives no dose without every input or to a child", () => {
    assert.match(carboplatin({ ...s, creatinine: "0.4" }, man).value, /^750 mg .*125 mL\/min \(capped\)/);
    assert.deepEqual(carboplatin({}, { ageYears: null, sex: "", weightKg: null, heightCm: null }).needs, ["target AUC", "creatinine", "age", "sex", "weight in the vitals"]);
    assert.deepEqual(carboplatin(s, { ...man, ageYears: 9 }), { value: "", needs: ["an adult patient"] });
  });
  it("follows a changed weight, and drops the dose when the weight is gone", () => {
    const c = { specialty: { [oncologyExam.id]: { ...s, carboplatin: carboplatin(s, man).value } } };
    assert.deepEqual(staleResults(c, man), []);
    assert.match(staleResults(c, { ...man, weightKg: 54 })[0].value, /^425 mg/);
    assert.deepEqual(staleResults(c, { ...man, weightKg: null }), [{ formId: "oncology-exam", field: "carboplatin", value: "" }]);
    assert.deepEqual(staleResults({ specialty: { [oncologyExam.id]: s } }, man), []); // never added by itself
  });
  it("writes past treatment", () => {
    assert.deepEqual(texts(oncologyHistory, { report1finding: "IDC, grade 2", report1site: "left breast", report1date: "2026-04-20", chemoDrug: "AC", chemoCycle: "4 of 4", chemoFrom: "2026-01-05", chemoTo: "2026-03-20", surgery: "MRM", surgeryDate: "2026-05-02" }), [
      "IDC, grade 2, site left breast, 20/04/2026",
      "chemotherapy AC, cycles 4 of 4, from 05/01/2026 to 20/03/2026",
      "MRM, 02/05/2026",
    ]);
  });
});

describe("oncology treatment", () => {
  const s = {
    chemoMed1name: "Inj. Paclitaxel 300 mg", chemoMed1generic: "Paclitaxel", chemoMed1dose: "175 mg/m2", chemoMed1when: "Day 1",
    chemoMed2name: "Inj. Carboplatin 450 mg", chemoMed2generic: "Carboplatin", chemoMed2dose: "AUC 5",
    chemoCycle: "2 of 6", chemoFrom: "2026-12-01",
    curativeSite: "chest wall", curativeDose: "50 Gy", curativeFractions: "25", surgery: "MRM", surgeryDate: "2026-11-02",
  };
  it("writes a therapy with one item per medicine", () => {
    const [chemo, radio, surgery] = formLines({ specialty: { [oncologyTreatment.id]: s } }, oncologyTreatment, "2026-12-24");
    assert.equal(chemo.head, "Chemotherapy (cycle 2 of 6, from 01/12/2026)");
    assert.deepEqual(chemo.items, ["Inj. Paclitaxel 300 mg, 175 mg/m2, Day 1", "Inj. Carboplatin 450 mg, AUC 5"]);
    assert.equal(chemo.text, `${chemo.head}: ${chemo.items.join("; ")}`);
    assert.equal(radio.text, "Radiotherapy: curative chest wall, 50 Gy, 25 fractions");
    assert.equal(surgery.text, "Surgery: MRM, 02/11/2026");
    assert.deepEqual(texts(oncologyTreatment, {}), []);
  });
  it("repeats the medicines with their doses, not the cycle, dates, radiotherapy or surgery", () => {
    const c = { specialty: { [oncologyTreatment.id]: { ...s }, [oncologyStaging.id]: { cancer: "Breast" }, "oncology-exam": { ecog: "1" } } as Record<string, Record<string, string>> };
    dropVisitFields(c);
    assert.deepEqual(texts(oncologyTreatment, c.specialty[oncologyTreatment.id]), ["Chemotherapy: Inj. Paclitaxel 300 mg, 175 mg/m2, Day 1; Inj. Carboplatin 450 mg, AUC 5"]);
    assert.deepEqual(Object.keys(c.specialty).sort(), ["oncology-staging", "oncology-treatment"]);
  });
  it("keeps an override reason with its medicine, unprinted, for one visit", () => {
    const over = { ...s, chemoMed2reason: "Tolerated before" };
    const at = (sheet: Record<string, string>) => treatmentDrugs({ specialty: { [oncologyTreatment.id]: sheet } });
    assert.deepEqual(at(over).map((d) => [d.reason, d.reasonField, d.line]), [["", "chemoMed1reason", -640], ["Tolerated before", "chemoMed2reason", -640]]);
    // Removing the first medicine moves the reason up with the second.
    const moved = { ...over, ...withoutRepeat(oncologyTreatment.blocks[0].fields, over, 1) };
    assert.deepEqual(at(moved).map((d) => [d.name, d.reason]), [["Inj. Carboplatin 450 mg", "Tolerated before"]]);
    assert.deepEqual(texts(oncologyTreatment, over), texts(oncologyTreatment, s));
    const c = { specialty: { [oncologyTreatment.id]: { ...over } } };
    dropVisitFields(c);
    assert.equal(at(c.specialty[oncologyTreatment.id])[1].reason, "");
  });
  it("gives every medicine to the safety checks", () => {
    assert.deepEqual(treatmentDrugs({ specialty: { [oncologyTreatment.id]: { ...s, hormonalMed1name: "Tab. Tamoxifen 20 mg" } } }).map((d) => d.generic || d.name), ["Paclitaxel", "Carboplatin", "Tab. Tamoxifen 20 mg"]);
  });
});

describe("chemotherapy dose", () => {
  const p: FormPatient = { ageYears: 52, sex: "female", weightKg: 60, heightCm: 158 }; // BSA 1.62
  const id = oncologyTreatment.id;
  it("multiplies by the body surface or the weight, and by the share given", () => {
    assert.deepEqual(perSizeDose("175 mg/m2", "80", "Paclitaxel", p), { value: "227 mg", sum: "175 × 1.62 m² × 80%", needs: [], warn: "" });
    assert.equal(perSizeDose("1,000 mg/m²", "", "Gemcitabine", p)!.value, "1620 mg");
    assert.equal(perSizeDose("6 mg/kg", "", "Trastuzumab", p)!.value, "360 mg");
    assert.equal(perSizeDose("1.2mg/m2", "", "Vincristine", p)!.value, "1.9 mg");
  });
  it("cautions about vincristine over 2 mg", () => {
    assert.match(perSizeDose("1.4 mg/m2", "", "Vincristine Sulfate", p)!.warn, /2 mg/);
  });
  it("works out nothing it cannot read, and says what is missing", () => {
    for (const d of ["", "AUC 5", "200 mg", "1000 mg/m2 BD", "75 mg/m2/day", "60-80 mg/m2"]) assert.equal(perSizeDose(d, "", "", p), null);
    assert.deepEqual(perSizeDose("175 mg/m2", "", "", { ...p, weightKg: null, heightCm: null })!.needs, ["weight in the vitals", "height in the vitals"]);
    assert.equal(perSizeDose("175 mg/m2", "", "", { ...p, heightCm: 5.2 })!.value, ""); // feet
    for (const share of ["0", "120", "."]) assert.equal(perSizeDose("175 mg/m2", share, "", p)!.value, "");
  });
  it("prints the used dose with its reduction, and the reduction also without it", () => {
    const s = { chemoMed1name: "Paclitaxel", chemoMed1dose: "175 mg/m2", chemoMed1percent: "80", chemoMed1why: "neuropathy", chemoMed1when: "Day 1", chemoRegimen: "AC-T", chemoCycle: "2 of 6", chemoDay: "1" };
    assert.deepEqual(texts(oncologyTreatment, { ...s, chemoMed1mg: "227 mg" }), ["Chemotherapy (AC-T, cycle 2 of 6, day 1): Paclitaxel, dose 227 mg (175 mg/m2, 80%: neuropathy), Day 1"]);
    assert.deepEqual(texts(oncologyTreatment, s), ["Chemotherapy (AC-T, cycle 2 of 6, day 1): Paclitaxel, 175 mg/m2, give 80%: neuropathy, Day 1"]);
  });
  it("follows the weight once used, goes when it cannot be worked out, and is not repeated next visit", () => {
    const at = (sheet: Record<string, string>) => ({ specialty: { [id]: { chemoMed2name: "Paclitaxel", chemoMed2dose: "175 mg/m2", ...sheet } } });
    assert.deepEqual(staleResults(at({}), p), []);
    assert.deepEqual(staleResults(at({ chemoMed2mg: "284 mg" }), p), []);
    assert.deepEqual(staleResults(at({ chemoMed2mg: "284 mg" }), { ...p, weightKg: 50 }), [{ formId: id, field: "chemoMed2mg", value: "259 mg" }]);
    assert.deepEqual(staleResults(at({ chemoMed2mg: "284 mg", chemoMed2dose: "AUC 5" }), p), [{ formId: id, field: "chemoMed2mg", value: "" }]);
    const c = at({ chemoMed2mg: "227 mg", chemoMed2percent: "80", chemoRegimen: "AC-T", chemoDay: "1" });
    dropVisitFields(c);
    assert.deepEqual(c.specialty[id], { chemoMed2name: "Paclitaxel", chemoMed2dose: "175 mg/m2", chemoMed2percent: "80", chemoRegimen: "AC-T" });
  });
});

describe("added calculators and fields", () => {
  const p: FormPatient = { ageYears: 70, sex: "female", weightKg: 60, heightCm: 158 };
  it("counts CHA2DS2-VASc with age and sex from the patient", () => {
    assert.equal(cha2ds2Vasc({ afRisks: "Hypertension|Stroke, TIA or embolism" }, p).value, "5 (hypertension, stroke, TIA or embolism, age 65-74, female)");
    assert.equal(cha2ds2Vasc({}, { ...p, ageYears: 50, sex: "male" }).value, "0");
    assert.deepEqual(cha2ds2Vasc({}, { ...p, ageYears: null, sex: "" }).needs, ["age", "sex"]);
  });
  it("writes QTc from QT and rate", () => {
    assert.deepEqual(texts(cardiacExam, { qt: "400", ecgRate: "75" }), ["ECG: QT 400 ms, rate 75 bpm, QTc 447 ms (Bazett)"]);
    assert.deepEqual(texts(cardiacExam, { qt: "400" }), ["ECG: QT 400 ms"]);
  });
  it("scores APGAR only from a full column", () => {
    const one = { appearanceR: "1", pulseR: "2", grimaceR: "1", activityR: "1", respirationR: "2" };
    assert.deepEqual(texts(childExam, { ...one, pulseL: "2" }), ["APGAR: 7/10 at 1 min"]);
  });
  it("writes receptors for breast cancer only", () => {
    const s = { cancer: "Breast", er: "Positive", erPercent: "80", pr: "Negative", her2: "2+", her2Ish: "Amplified", ki67: "20" };
    assert.deepEqual(texts(oncologyStaging, s), ["Breast cancer", "ER positive (80%), PR negative, HER2 2+, HER2 FISH amplified, Ki-67 20%"]);
    assert.deepEqual(texts(oncologyStaging, { ...s, cancer: "Lung" }), ["Lung cancer"]);
  });
  it("writes BI-RADS by side and the glaucoma findings", () => {
    assert.deepEqual(texts(breastExam, { biradsR: "4A", biradsL: "2", imagingType: "Mammogram", imagingDate: "2026-12-20" }), ["Mammogram, 20/12/2026, BI-RADS: right 4A; left 2"]);
    assert.deepEqual(texts(eyeExam, { cdrR: "0.7", cdrL: "0.4", cctR: "540", targetIopR: "15" }), ["Glaucoma: Cup:disc ratio R 0.7, L 0.4; Corneal thickness R 540 µm; Target IOP R 15 mmHg"]);
    const hint = eyeExam.blocks.find((b) => b.id === "glaucoma")!.hint!;
    assert.equal(hint({ iopR: "22", targetIopR: "15", iopL: "12", targetIopL: "15" }, TODAY), "IOP is above target: R 22 mmHg.");
  });
});

describe("cancer staging", () => {
  it("writes one prefix for the code", () => {
    assert.equal(tnmCode({ classification: "Pathological", t: "T2", n: "N1", m: "M0" }), "pT2N1M0");
    assert.equal(tnmCode({ classification: "Pathological after treatment", t: "pT1a", n: "N0" }), "ypT1aN0");
    assert.equal(tnmCode({ t: "T2" }), "T2");
    assert.equal(tnmCode({ classification: "Clinical" }), "");
  });
  it("prints the stages the doctor chose, and Gleason only for prostate", () => {
    const s = { cancer: "Prostate", t: "T2a", n: "N0", m: "M0", psa: "12", gleason1: "3", gleason2: "4", gradeGroup: "2", ajccStage: "Stage IIB", ajccEdition: "8th edition" };
    assert.deepEqual(texts(oncologyStaging, s), ["Prostate cancer, T2aN0M0", "PSA 12 ng/mL, Gleason 7 (3 + 4), grade group 2", "AJCC stage IIB (8th edition)"]);
    assert.deepEqual(texts(oncologyStaging, { ...s, cancer: "Breast", figoStage: "IB1" }), ["Breast cancer, T2aN0M0", "AJCC stage IIB (8th edition)", "FIGO stage IB1"]);
  });
});

describe("rheumatology and growth", () => {
  it("scores ASDAS only from complete, valid answers", () => {
    const s = { backPain: "6", peripheral: "4", stiffness: "5", patientGlobal: "6", crp: "10" };
    // 0.72 + 0.30 + 0.66 + 0.28 + 0.58 × ln 11 = 3.35
    assert.equal(asdas(s).crp!.toFixed(2), "3.35");
    assert.equal(asdas(s).esr, null);
    assert.deepEqual(texts(rheumatologyExam, s), ["ASDAS: CRP 3.4 (high)"]);
    assert.equal(asdas({ ...s, crp: "0" }).crp, asdas({ ...s, crp: "2" }).crp);
    assert.equal(asdas({ ...s, backPain: "11" }).crp, null);
    assert.equal(asdas({ ...s, backPain: "" }).crp, null);
  });
  it("gives a target height from centimetres only", () => {
    assert.equal(targetHeight({ fatherCm: "170", motherCm: "157", childSex: "Boy" }), "mid-parental height 170.0 cm, target 161.5-178.5 cm");
    assert.equal(targetHeight({ fatherCm: "170", motherCm: "157", childSex: "Girl" }), "mid-parental height 157.0 cm, target 148.5-165.5 cm");
    assert.equal(targetHeight({ fatherCm: "5.7", motherCm: "157", childSex: "Boy" }), "");
  });
});

describe("patient data", () => {
  it("every form is on the server's list, so a group never carries one", async () => {
    const api = await readFile(new URL("../../../../../api/src/doctor-groups/group-input.ts", import.meta.url), "utf8");
    const listed = [...(/PATIENT_FORMS = \[([^\]]+)\]/.exec(api)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(listed.sort(), SPECIALTY_FORMS.map((f) => f.id).sort());
  });
  it("examinations are not repeated with the last visit, histories are", () => {
    assert.ok(EXAM_FORM_IDS.includes("eye-exam") && EXAM_FORM_IDS.includes("oncology-exam"));
    assert.ok(!EXAM_FORM_IDS.some((id) => id.endsWith("history")));
  });
});

describe("dental chart", () => {
  const put = (s: Record<string, string>, id: string, teeth: string[], on = true) => ({ ...s, ...setFinding(s, id, teeth, on) });
  it("numbers teeth by ISO 3950", () => {
    assert.deepEqual(["UR8", "UL1", "LL6", "LR3", "URE", "ULA", "LLC", "LRD"].map(fdi), ["18", "21", "36", "43", "55", "61", "73", "84"]);
  });
  it("writes one line a finding, teeth with the same surfaces together", () => {
    let s = put({}, "caries", ["LL7", "UR6", "UR7"]);
    assert.deepEqual(texts(dentalChart, s), ["Caries (UR7 UR6 LL7)".replace("UR7 UR6", "UR6 UR7")]);
    const caries = FINDINGS.find((f) => f.id === "caries")!;
    s = { ...s, caries: setDetail(s, caries, ["UR6", "UR7"], "O", true) };
    s = { ...s, caries: setDetail(s, caries, ["UR6", "UR7"], "M", true) };
    assert.deepEqual(texts(dentalChart, s), ["Caries: MO (UR6 UR7); (LL7)"]);
    assert.deepEqual(teethParts(texts(dentalChart, s)[0]), ["Caries: MO ", ["UR6", "UR7"], "; ", ["LL7"]]);
    // The print profile splits "name, note" at a comma.
    assert.ok(!FINDINGS.some((f) => f.label.includes(",")));
  });
  it("keeps no caries on a missing tooth, and no missing under a filling", () => {
    let s = put(put({}, "caries", ["UR6", "UL6"]), "missing", ["UR6"]);
    assert.deepEqual([s.caries, s.missing], ["UL6", "UR6"]);
    s = put(s, "bridge", ["UR6"]);
    assert.equal(s.missing, "UR6");
    s = put(s, "filled", ["UR6"]);
    assert.equal(s.missing, "");
  });
});

describe("diet chart", () => {
  it("lists meals in the order of the day, the time once", () => {
    const c = { ...emptyContent(), diet: [newDietItem("dinner", "20:30", { label: "Rice", amount: "1", unit: "cup" }), newDietItem("breakfast", "08:00", { label: "Boiled egg", amount: "2", unit: "piece" })] };
    assert.deepEqual(formatDiet(c, TODAY).map((g) => [g.label, g.lines.map((l) => [l.index, l.text])]), [
      ["Breakfast, 8:00 AM", [[1, "Boiled egg, 2 pieces"]]],
      ["Dinner, 8:30 PM", [[0, "Rice, 1 cup"]]],
    ]);
  });
  it("builds its samples from known foods, each with a Bangla name", () => {
    assert.ok(FOODS.every((x) => x.labelBn));
    for (const s of DIET_SAMPLES) assert.equal(new Set(s.items.map((i) => `${i.meal}|${i.label}`)).size, s.items.length, s.name);
  });
  it("works out the energy of an adult only with everything it needs", () => {
    const man: FormPatient = { ageYears: 40, sex: "male", weightKg: 70, heightCm: 170 };
    // 700 + 1062.5 - 200 + 5 = 1567.5; x 1.375 = 2155
    assert.equal(dailyEnergy({ activity: "Light" }, man).value, "2150");
    assert.equal(dailyEnergy({ activity: "Light", change: "-500" }, man).value, "1650");
    assert.deepEqual(dailyEnergy({}, { ...man, weightKg: null }), { value: "", needs: ["weight", "activity"] });
    assert.equal(dailyEnergy({ activity: "Light" }, { ...man, ageYears: 9 }).value, "");
  });
  it("never replaces an energy the doctor typed", () => {
    assert.deepEqual(staleResults({ specialty: { "diet-goals": { kcal: "1800", activity: "Light" } } }, { ageYears: 40, sex: "male", weightKg: 70, heightCm: 170 }), []);
  });
});

describe("physiotherapy", () => {
  it("reads where, how much, how often and how long", () => {
    assert.equal(physioText({ label: "TENS", region: "Knee", side: "R", dose: "15 min", frequency: "Once daily", duration: { value: 10, unit: "d" } }), "TENS: Knee (right), 15 min, Once daily, 10 days");
    assert.equal(physioText({ label: "TENS" }), "TENS");
  });
});

it("the pad and print show the same pictures, each once, and know the line they open", () => {
  const c = { specialty: { "exam-pictures": { chest: "Show", chestMark1: "10,20,wheeze" }, "breast-exam": { diagram: "Show" }, [entExam.id]: { tonsils: "Enlarged" } } };
  const list = figures(c);
  assert.deepEqual(list.map((f) => [f.id, f.formId]), [["chest", "exam-pictures"], ["tonsils", entExam.id], ["breasts", "breast-exam"]]);
  assert.equal(list[0].marks?.length, 1);
  assert.equal(formAtLine("oe", list[0].index)?.id, "exam-pictures");
  assert.equal(formAtLine("oe", list[2].index)?.id, "breast-exam");
  assert.deepEqual(figures({}), []);
});
