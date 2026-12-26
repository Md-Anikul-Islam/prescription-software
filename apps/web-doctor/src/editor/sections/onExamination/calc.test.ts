import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calcFinding, calcNeeds, calcPatient, calcValue, parseCalcTermId, staleCalcFindings } from "./calc.ts";

const man45 = calcPatient({ ageYears: 45, sex: "M" });
const vitals = { height: "165", weight: "72", bp: "130/85" };

describe("O/E calculators", () => {
  it("works out the body calculators from the vitals", () => {
    assert.equal(calcValue("bsa", undefined, vitals, man45), "1.82 m²");
    assert.equal(calcValue("bmr", undefined, vitals, man45), "1531 kcal/day");
    assert.equal(calcValue("tdee", "sedentary", vitals, man45), "1837 kcal/day (sedentary)");
    assert.equal(calcValue("ibw", undefined, vitals, man45), "61.4 kg");
    assert.equal(calcValue("map", undefined, vitals, man45), "100 mmHg");
    assert.match(calcValue("egfr", "1.1", vitals, man45), /^\d+ mL\/min\/1\.73m² \(G\d\w?, Cr 1\.1 mg\/dL\)$/);
  });

  it("says what is missing", () => {
    assert.deepEqual(calcNeeds("bmr", { weight: "72" }, calcPatient(null)), ["height", "age", "sex"]);
    assert.deepEqual(calcNeeds("map", {}, man45), ["BP"]);
    assert.equal(calcValue("egfr", "", vitals, man45), "");
  });

  it("adds a finding that follows the vitals", () => {
    const f = calcFinding("tdee", "moderate", vitals, man45);
    assert.deepEqual(parseCalcTermId(f?.termId), { id: "tdee", input: "moderate" });
    const findings = [f!, { label: "Anaemia", value: "Mild" }];
    assert.deepEqual(staleCalcFindings(findings, vitals, man45), []);
    const stale = staleCalcFindings(findings, { ...vitals, weight: "80" }, man45);
    assert.equal(stale.length, 1);
    assert.equal(stale[0].index, 0);
    assert.match(stale[0].value, /\(moderate\)$/);
    // Inputs gone: the last value stays.
    assert.deepEqual(staleCalcFindings(findings, {}, man45), []);
  });

  it("scores GCS only when all three are chosen", () => {
    assert.equal(calcValue("gcs", "3-4-5", {}, calcPatient(null)), "12/15 (E3 V4 M5)");
    assert.equal(calcValue("gcs", "3--5", {}, calcPatient(null)), "");
    assert.equal(calcFinding("gcs", "4-5-6", {}, calcPatient(null))?.termId, "calc:gcs:4-5-6");
  });
});
