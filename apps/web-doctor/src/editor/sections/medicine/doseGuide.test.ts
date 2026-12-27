import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DoseRule } from "../../../catalog/doseRules.ts";
import { emptyContent, type InvItem, type RxLine } from "../../content.ts";
import { guideFor, guideHint, guidePatient, isApplied, patientEgfr, rulesFor, type GuidePatient } from "./doseGuide.ts";

// Made-up medicines and numbers: these tests check the arithmetic, not any real dose.
const rule = (x: Partial<DoseRule> = {}): DoseRule => ({
  id: "1", generic: "Testamol", form: "", strength: "", dose: "", duration: "", meal: "", route: "", note: "",
  childMgPerKg: null, childTimes: null, childMaxMg: null, childNote: "", renalEgfrBelow: null, renalNote: "", pregnancyNote: "", ...x,
});
const line = (x: Partial<RxLine> = {}): RxLine => ({
  brand: "Testa", generic: "Testamol", form: "syrup", strength: "120 mg/5 mL", dose: "", unit: "teaspoon", timing: "", duration: "", doseSource: "manual", confirmed: true, ...x,
});
const pt = (x: Partial<GuidePatient> = {}): GuidePatient => ({ child: false, weightKg: null, pregnant: false, renal: false, egfr: null, ...x });
const childRule = rule({ childMgPerKg: 15, childTimes: 4 });
const TODAY = "2026-12-27";

describe("dose guide: which rule", () => {
  it("matches the generic whatever the case, spaces and order of a combination", () => {
    const combo = rule({ generic: "Beta  acid + Alpha" });
    assert.equal(rulesFor([combo], line({ generic: "alpha+beta acid" })).length, 1);
    assert.equal(rulesFor([combo], line({ generic: "Alpha" })).length, 0);
    assert.equal(rulesFor([rule({ generic: "Ferrous sulfate" })], line({ generic: "Ferrous fumarate" })).length, 0);
    assert.equal(rulesFor([rule({ generic: "" })], line({ generic: "" })).length, 0);
  });
  it("keeps to the form and strength the rule names, the most exact first", () => {
    const any = rule({ id: "any" }), syrup = rule({ id: "syrup", form: "Syrup" }), strong = rule({ id: "strong", strength: "120mg/5ml" }), tab = rule({ id: "tab", form: "Tablet" });
    assert.deepEqual(rulesFor([any, syrup, tab, strong], line()).map((r) => r.id), ["strong", "syrup", "any"]);
  });
  it("takes each part from the most exact rule that has it", () => {
    const g = guideFor([rule({ renalNote: "General" }), rule({ form: "Syrup", childMgPerKg: 15, childTimes: 4 })], line(), pt({ child: true, weightKg: 12, renal: true }))!;
    assert.equal(g.child?.dose?.ml, 7.5);
    assert.equal(g.kidney?.note, "General");
    assert.equal(guideFor([], line(), pt()), null);
  });
});

describe("dose guide: child", () => {
  const child = (r: DoseRule, l = line(), weightKg: number | null = 12) => guideFor([r], l, pt({ child: true, weightKg }))!.child!;
  it("works out mL for a syrup from the weight and the strength", () => {
    const c = child(childRule);
    assert.deepEqual(c.dose, { mg: 180, ml: 7.5 });
    assert.deepEqual(c.patch, { dose: "7.5+7.5+7.5+7.5", unit: "ml" });
  });
  it("never goes over the maximum, also after rounding", () => {
    const c = child(rule({ childMgPerKg: 15, childTimes: 4, childMaxMg: 100 }), line(), 30);
    assert.equal(c.capped, true);
    assert.deepEqual(c.dose, { mg: 100, ml: 4.1 }); // 4.17 mL would be 100 mg; 4.2 mL is more
    assert.equal(child(rule({ childMgPerKg: 15, childTimes: 4, childMaxMg: 180 })).capped, false);
  });
  it("does not round a very small dose up to double", () => {
    const c = child(rule({ childMgPerKg: 0.01, childTimes: 2 }), line({ strength: "0.05 mg/mL" }), 5);
    assert.deepEqual(c.dose, { mg: 0.05, ml: 1 });
  });
  it("gives nothing to use without a weight, a known strength, or for an injection or combination", () => {
    assert.match(child(childRule, line(), null).missing, /weight/);
    assert.match(child(childRule, line({ strength: "" })).missing, /mg per mL/);
    assert.match(child(childRule, line({ form: "inj", strength: "120 mg/mL" })).missing, /by mouth/);
    assert.match(child(rule({ generic: "A+B", childMgPerKg: 15, childTimes: 4 }), line({ generic: "A + B" })).missing, /Combination/);
    for (const l of [line({ strength: "" }), line({ form: "inj" })]) assert.equal(child(childRule, l).patch, null);
    assert.ok(child({ ...childRule, form: "Injection" }, line({ form: "inj", strength: "120 mg/mL" })).patch);
  });
  it("an adult is not given a child dose, nor a child the adult one", () => {
    const g = guideFor([rule({ dose: "1+0+1", childMgPerKg: 15, childTimes: 4 })], line(), pt({ weightKg: 60 }))!;
    assert.equal(g.child?.patch, null);
    assert.equal(g.standard?.usable, true);
    assert.equal(guideFor([rule({ dose: "1+0+1" })], line(), pt({ child: true }))!.standard?.usable, false);
  });
});

describe("dose guide: standard dose", () => {
  it("turns the admin's words into the editor's values", () => {
    const g = guideFor([rule({ dose: "1+0+1", duration: "5 days", meal: "After meal" })], line({ form: "tab" }), pt())!;
    assert.deepEqual(g.standard?.patch, { dose: "1+0+1", unit: "tablet", timing: "after_food", duration: "5d" });
    assert.equal(isApplied(line({ form: "tab", ...g.standard!.patch }), g.standard!.patch), true);
  });
  it("keeps words it does not know, and leaves alone what the rule does not say", () => {
    assert.deepEqual(guideFor([rule({ dose: "10 mL twice" })], line(), pt())!.standard?.patch, { dose: "10 mL twice", unit: "" });
    assert.equal(guideFor([rule({ dose: "1+0+1", meal: "After dialysis" })], line(), pt())!.standard?.patch.timing, "After dialysis");
  });
});

describe("dose guide: this patient", () => {
  const p = (x: object) => ({ ageYears: 50, sex: "male", conditions: [] as string[], ...x });
  const lab = (x: Partial<InvItem>): InvItem => ({ label: "S. Creatinine", mode: "report", value: "2", unit: "mg/dL", ...x });
  const egfr = (inv: InvItem[], x: object = {}) => patientEgfr(p(x), { ...emptyContent(), inv });
  it("reads the eGFR from reports and the calculator", () => {
    const v = egfr([lab({})])!;
    assert.ok(v > 30 && v < 45);
    assert.equal(egfr([lab({ value: "176.8", unit: "µmol/L" })]), v);
    assert.equal(egfr([lab({ label: "eGFR", value: "38 mL/min", unit: undefined })]), 38);
    assert.equal(egfr([lab({ date: "2025-01-01" }), lab({ label: "eGFR", value: "70", date: "2026-01-01" })]), 70);
    const c = emptyContent();
    c.oe.findings = [{ termId: "calc:egfr:2", label: "eGFR" }];
    assert.equal(patientEgfr(p({}), c), v);
  });
  it("does not guess: no unit, no sex, a child, urine or only advised", () => {
    assert.equal(egfr([lab({ unit: undefined })]), null);
    assert.equal(egfr([lab({})], { sex: "" }), null);
    assert.equal(egfr([lab({})], { ageYears: 9 }), null);
    assert.equal(egfr([lab({ label: "Urine creatinine" })]), null);
    assert.equal(egfr([lab({ mode: "advised" })]), null);
  });
  it("shows the kidney note by eGFR, or by written kidney disease when there is no eGFR", () => {
    const on = (r: Partial<DoseRule>, x: Partial<GuidePatient>) => guideFor([rule({ renalNote: "Advice", ...r })], line(), pt(x))!.kidney!.applies;
    assert.equal(on({ renalEgfrBelow: 30 }, { egfr: 38 }), false);
    assert.equal(on({ renalEgfrBelow: 30 }, { egfr: 29 }), true);
    assert.equal(on({ renalEgfrBelow: 30 }, { renal: true }), true);
    assert.equal(on({}, { egfr: 59 }), true);
    assert.equal(on({}, { egfr: 90 }), false);
    assert.equal(on({}, {}), false);
  });
  it("knows a pregnancy from the conditions, this visit's diagnosis or a running EDD", () => {
    const c = emptyContent();
    const woman = p({ sex: "female", ageYears: 28 });
    assert.equal(guidePatient(woman, c, TODAY).pregnant, false);
    assert.equal(guidePatient({ ...woman, conditions: ["Pregnancy"] }, c, TODAY).pregnant, true);
    assert.equal(guidePatient(woman, { ...c, dx: [{ label: "Pregnancy 12 weeks", status: "confirmed" }] }, TODAY).pregnant, true);
    const dated = (lmp: string) => ({ ...c, specialty: { "gyne-history": { lmp, eddFrom: "From LMP" } } });
    assert.equal(guidePatient(woman, dated("2026-10-01"), TODAY).pregnant, true);
    assert.equal(guidePatient(woman, dated("2024-10-01"), TODAY).pregnant, false);
    assert.equal(guidePatient(null, c, TODAY).child, false);
  });
});

describe("dose guide: the line under the medicine", () => {
  const hint = (r: DoseRule, p: GuidePatient, l = line()) => guideHint(guideFor([r], l, p)!, p);
  const kid = pt({ child: true, weightKg: 12 });
  it("is empty for an adult with nothing special", () => {
    assert.deepEqual(hint(rule({ dose: "1+0+1", childMgPerKg: 15, childTimes: 4, renalNote: "K", pregnancyNote: "P" }), pt()).parts, []);
  });
  it("offers the child dose in one press", () => {
    const h = hint(childRule, kid);
    assert.deepEqual(h.parts, [{ label: "Child", text: "7.5 mL per dose, 4 times a day (12 kg)" }]);
    assert.ok(h.use);
  });
  it("offers no one-press Use when there is advice to read first", () => {
    assert.equal(hint({ ...childRule, renalNote: "Advice" }, { ...kid, renal: true }).use, null);
    assert.equal(hint({ ...childRule, childNote: "Not for infants" }, kid).use, null);
    assert.equal(hint(childRule, { ...kid, weightKg: null }).parts[0].text, "15 mg/kg per dose. Write the weight in the vitals first.");
  });
});
