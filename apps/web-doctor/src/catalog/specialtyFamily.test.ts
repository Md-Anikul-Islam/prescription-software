import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { specialtyFamily, specialtyMedicines, specialtyTier } from "./specialtyFamily.ts";

const PRESETS = new URL("../../../api/prisma/presets/", import.meta.url);
type Pack = { specialty: string; terms: Record<string, { label: string; score: number }[]> };
const packs = async (dir: URL): Promise<Pack[]> =>
  Promise.all((await readdir(dir)).filter((f) => f.endsWith(".json") && f !== "index.json").map(async (f) => JSON.parse(await readFile(new URL(f, dir), "utf8")) as Pack));

describe("specialty families", () => {
  it("reads a specialty however it is written", () => {
    const cases: Record<string, string> = {
      Dentist: "dental", dentistry: "dental", "Eye specialist": "eye", Ophthalmology: "eye", eye: "eye", ENT: "ent", "e.n.t": "ent",
      "Orthopaedic surgeon": "ortho", Paediatrics: "paeds", "pediatrics surgery": "paedsurgery", "Child specialist": "paeds",
      Nutritionist: "nutrition", "Physical Medicine": "physical", "Physical medicine & rheumatology": "physical", rheumatology: "rheum",
      Neurosurgery: "neurosurgery", neuromedicine: "neuro", neurology: "neuro", psychiatrist: "psych", "respiratory medicine": "chest",
      pulmonologist: "chest", "Cardiovascular surgery": "cardio", "vascular surgery": "vascular", "trauma and burn surgery": "plastic",
      gynecologysurgery: "gyne", "hepatobiliary surgery": "hepato", hematology: "haem", "general physician": "general", medicine: "general",
      "General Surgery": "surgery", "Clinical oncology": "oncology", "Medical oncology": "oncology", gastroenterology: "gastro", urology: "uro", nephrology: "nephro",
    };
    for (const [name, key] of Object.entries(cases)) assert.equal(specialtyFamily(name)?.key, key, name);
  });
  it("puts the doctor's own field first, then the general lists", () => {
    assert.equal(specialtyTier("Dentist", "dentistry"), 2);
    assert.equal(specialtyTier("Eye specialist", "ophthalmology"), 2);
    assert.equal(specialtyTier("Endocrinology", "diabetology"), 2);
    assert.equal(specialtyTier("Dentist", "general physician"), 1);
    assert.equal(specialtyTier("Dentist", ""), 1);
    assert.equal(specialtyTier("Dentist", "eye"), 0);
    assert.equal(specialtyTier("", "medicine"), 1);
  });
});

describe("presets of every specialty", () => {
  it("has the field's own complaints, findings, tests, diagnoses, plans and advice on top", async () => {
    const all = [...(await packs(PRESETS)), ...(await packs(new URL("top/", PRESETS)))];
    for (const doctor of new Set(all.map((p) => p.specialty))) {
      for (const section of ["cc", "oe", "inv", "dx", "plan", "adv"]) {
        const own = all.filter((p) => specialtyTier(doctor, p.specialty) === 2).flatMap((p) => p.terms[section] ?? []);
        const curated = own.filter((t) => t.score > 20);
        assert.ok(curated.length >= 3, `${doctor}: ${section} has ${curated.length} of its own`);
      }
    }
  });
});

describe("medicines of a specialty", () => {
  const med = (g: string, form: string, rank = 1000) => ({ g, form, rank, boost: 0 });
  it("takes one of each generic first, in the form the field uses", () => {
    const meds = [med("moxifloxacin", "Tablet", 1), med("moxifloxacin", "Eye Drops", 5), med("moxifloxacin", "Eye Drops", 9), med("olopatadine", "Eye Drops"), med("amlodipine", "Tablet")];
    assert.deepEqual(specialtyMedicines(meds, "Ophthalmology", 10).map((m) => [m.g, m.rank]), [["olopatadine", 1000], ["moxifloxacin", 5], ["moxifloxacin", 9]]);
  });
  it("does not take a combination for a single generic, or an injection before a tablet", () => {
    const meds = [med("amlodipine + atenolol", "Tablet"), med("losartan potassium", "Tablet"), med("paracetamol", "IV Infusion"), med("paracetamol", "Tablet")];
    assert.deepEqual(specialtyMedicines(meds, "Cardiology", 10).map((m) => m.g), ["losartan potassium"]);
    assert.equal(specialtyMedicines(meds, "Medicine", 10)[0].form, "Tablet");
    const both = [med("paracetamol", "Syrup", 1), med("paracetamol", "Tablet", 5)];
    assert.equal(specialtyMedicines(both, "Dentist", 10)[0].form, "Tablet");
    assert.equal(specialtyMedicines(both, "Child specialist", 10)[0].form, "Syrup");
    assert.deepEqual(specialtyMedicines(meds, "Astrology", 10), []);
  });
});
