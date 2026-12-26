import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { childDose, childDosePatch, fitsOneChild, mgPerMl, timesOf } from "./childDose.ts";

describe("child dose", () => {
  it("reads the strength of a liquid, not of a tablet or a combination", () => {
    assert.equal(mgPerMl("120 mg/5 ml"), 24);
    assert.equal(mgPerMl("80mg/mL"), 80);
    for (const s of ["500 mg", "", "400 mg+57 mg/5 ml", "120 mg/0 ml"]) assert.equal(mgPerMl(s), null);
  });
  it("gives mg, and mL for a liquid", () => {
    assert.deepEqual(childDose(12, 15, 24), { mg: 180, ml: 7.5 });
    assert.deepEqual(childDose(12, 15, null), { mg: 180, ml: null });
    assert.equal(childDose(null, 15, 24), null);
    assert.equal(childDose(12, 0, 24), null);
  });
  it("is not remembered for the next patient", () => {
    assert.equal(fitsOneChild(4, { unit: "ml" }), true);
    assert.equal(fitsOneChild(4, { unit: "teaspoon" }), false);
    assert.equal(fitsOneChild(40, { unit: "ml" }), false);
    assert.equal(fitsOneChild(null, { unit: "ml" }), false);
  });
  it("keeps the times of day already chosen", () => {
    const d = { mg: 180, ml: 7.5 };
    assert.equal(timesOf("1+0+1"), 2);
    assert.deepEqual(childDosePatch({ dose: "0+1+1" }, d, 2), { dose: "0+7.5+7.5", unit: "ml" });
    assert.deepEqual(childDosePatch({ dose: "" }, d, 2), { dose: "7.5+0+7.5", unit: "ml" });
    assert.deepEqual(childDosePatch({ dose: "1+0+1" }, { mg: 180, ml: null }, 3), { dose: "180+180+180", unit: "mg" });
  });
});
