import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isWeakMatch, medicineKeys, medicineQuery, medicineTier } from "./medicine-match";
import { orderMedicines } from "./medicine-order";

const napa = { brand: "Napa", generic: "Paracetamol", strength: "500 mg", form: "Tablet" };
const tier = (m: Parameters<typeof medicineKeys>[0], q: string) => medicineTier(medicineKeys(m), medicineQuery(q));

// The same cases in apps/web-doctor/src/catalog/medicineMatch.test.ts: online and offline must agree.
describe("medicine match", () => {
  it("matches name with strength or form, however it is spaced", () => {
    for (const q of ["napa 500", "napa 500 mg", "napa 500mg", "Napa 500 m", "paracetamol 500", "napa tab"]) assert.ok(tier(napa, q) >= 0, q);
    assert.equal(tier(napa, "napa 665"), -1);
    assert.equal(tier({ ...napa, strength: "0.5 mg" }, "napa 0.5"), 1);
    assert.equal(tier({ ...napa, strength: "1.5 mg" }, "napa 5"), -1);
    assert.equal(tier(napa, "500"), -1);
  });

  it("puts the strength typed in full before one that only starts with it", () => {
    assert.equal(tier({ ...napa, strength: "5 mg" }, "napa 5"), 1);
    assert.equal(tier(napa, "napa 5"), 3);
  });

  it("matches from one letter, and inside a brand from two", () => {
    assert.equal(tier(napa, "n"), 1);
    assert.equal(tier(napa, "p"), 2);
    assert.equal(tier(napa, "a"), -1);
    assert.equal(tier(napa, "apa"), 5);
    assert.equal(tier(napa, "ace"), -1);
    assert.equal(tier(napa, "cetamol"), 4);
    assert.equal(tier({ ...napa, brand: "Napa Extra" }, "extra"), 3);
  });

  it("does not lift the doctor's own medicine for a few letters inside its brand", () => {
    assert.equal(isWeakMatch(napa, "ap"), true);
    assert.equal(isWeakMatch(napa, "nap"), false);
    const list = [{ brand: "Aprocin", generic: "Ciprofloxacin", own: 0 }, { ...napa, own: 40 }];
    const names = (q: string) => orderMedicines(list, q, { sponsored: () => false, own: (m) => m.own }).map((m) => m.brand);
    assert.deepEqual(names("ap"), ["Aprocin", "Napa"]);
    assert.deepEqual(names("n"), ["Napa", "Aprocin"]);
  });
});
