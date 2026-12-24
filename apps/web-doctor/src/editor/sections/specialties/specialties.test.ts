import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanTeeth, splitTeeth, teethCross, toggleTooth, withTeeth } from "./dentistry/teeth.ts";
import { editorSpecialty } from "./doctorSpecialty.ts";
import { entDiagrams, entExam, toggleSeptum } from "./ent/exam.ts";
import { countForms, formAtLine, formLines, formsFor, SPECIALTY_FORMS } from "./forms/index.ts";
import { eddText, FROM_LMP, FROM_USG, gyneHistory } from "./gynecology/history.ts";
import { gyneExam } from "./gynecology/exam.ts";

const TODAY = "2026-12-21";
const texts = (form: typeof entExam, sheet: Record<string, string>) => formLines({ specialty: { [form.id]: sheet } }, form, TODAY).map((l) => l.text);

describe("doctor's specialty", () => {
  it("reads the ways a specialty is written", () => {
    const cases: Record<string, string | null> = {
      dentistry: "dental", Dentist: "dental", Orthodontist: "dental", "Oral & Maxillofacial Surgery": "dental",
      ent: "ent", "E.N.T": "ent", "ENT & Head Neck Surgery": "ent", Otolaryngologist: "ent",
      orthopedics: "ortho", "Orthopaedic surgeon": "ortho",
      gynecology: "gyne", GynecologySurgery: "gyne", "Gynae & Obs": "gyne", Obstetrics: "gyne",
      general: null, Gastroenterology: null, cardiology: "cardio", "": null,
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
  it("fit the server's limit of 80 fields a sheet and never share a pad line index", () => {
    const seen = new Set<number>();
    for (const f of SPECIALTY_FORMS) {
      const ids = f.blocks.flatMap((b) => b.fields.map((x) => x.id));
      assert.ok(ids.length <= 80, `${f.id}: ${ids.length}`);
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
    assert.deepEqual(formsFor("oe", "ent", {}), [entExam]);
    assert.deepEqual(formsFor("oe", null, {}), []);
    assert.deepEqual(formsFor("oe", null, { specialty: { "gyne-exam": { sfh: "28" } } }), [gyneExam]);
    assert.equal(countForms("hx", { specialty: { "gyne-history": { mc: "Regular" } } }), 1);
  });
});
