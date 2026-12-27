import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { doseRuleProblem, overwriteDoseRule, patchDoseRule, readDoseRule } from "./dose-rules";

const NOW = "2026-12-27T00:00:00.000Z";
// Made-up medicine and numbers: these tests are about storage, not about any real dose.
const rule = (x: Record<string, unknown> = {}) => readDoseRule({ id: "1", generic: "Testamol", dose: "1+0+1", updatedAt: NOW, ...x }, () => "new");

describe("dose rules", () => {
  it("reads a rule saved before the child, kidney and pregnancy fields", () => {
    const r = rule();
    assert.equal(r.childMgPerKg, null);
    assert.equal(r.renalNote, "");
    assert.equal(doseRuleProblem(r), null);
  });
  it("ignores a stored number that is not a positive number", () => {
    for (const bad of [0, -3, "x", "", null, Infinity]) assert.equal(rule({ childMgPerKg: bad }).childMgPerKg, null);
  });
  it("changes only the fields sent; null and empty clear", () => {
    const r = rule({ childMgPerKg: 7, childTimes: 2, renalNote: "Advice" });
    assert.deepEqual(patchDoseRule(r, { dose: "0+0+1" }, NOW), { ...r, dose: "0+0+1" });
    const cleared = patchDoseRule(r, { childMgPerKg: null, childTimes: null, renalNote: "" }, NOW);
    assert.equal(cleared.childMgPerKg, null);
    assert.equal(cleared.renalNote, "");
    assert.equal(patchDoseRule(r, { generic: " " }, NOW).generic, "Testamol");
  });
  it("an older import file does not wipe the guide fields, a newer one can", () => {
    const r = rule({ note: "Old", childMgPerKg: 7, childTimes: 2, pregnancyNote: "Advice" });
    const old = overwriteDoseRule(r, { generic: "Testamol", dose: "1+1+1" }, NOW);
    assert.equal(old.dose, "1+1+1");
    assert.equal(old.note, "");
    assert.equal(old.childMgPerKg, 7);
    assert.equal(old.pregnancyNote, "Advice");
    assert.equal(overwriteDoseRule(r, { dose: "1+1+1", pregnancyNote: "" }, NOW).pregnancyNote, "");
  });
  it("needs some advice, and a child dose needs both mg/kg and times a day", () => {
    assert.match(doseRuleProblem(rule({ dose: "" }))!, /standard dose/);
    assert.equal(doseRuleProblem(rule({ dose: "", pregnancyNote: "Advice" })), null);
    assert.match(doseRuleProblem(rule({ childMgPerKg: 7 }))!, /times a day/);
    assert.match(doseRuleProblem(rule({ childMaxMg: 70 }))!, /mg\/kg/);
    assert.match(doseRuleProblem(rule({ renalEgfrBelow: 30 }))!, /advice/);
  });
});
