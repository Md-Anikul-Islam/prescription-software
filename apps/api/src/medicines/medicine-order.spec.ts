import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBoundProduct, orderMedicines } from "./medicine-order";

const bind = { brand: "Amodis", generic: "Amlodipine", company: "Square" };
const med = (brand: string, generic: string, own = 0) => ({ brand, generic, company: "", own });
const order = (list: ReturnType<typeof med>[], q: string) =>
  orderMedicines(list, q, { sponsored: (m) => isBoundProduct(m, bind), own: (m) => m.own }).map((m) => m.brand);

describe("medicine order", () => {
  it("puts sponsored first, then own by score, then the rest as given", () => {
    const list = [med("Amlocard", "Amlodipine"), med("Camlodin", "Amlodipine", 3), med("Amdocal", "Amlodipine", 9), med("Amodis", "Amlodipine")];
    assert.deepEqual(order(list, "amlod"), ["Amodis", "Amdocal", "Camlodin", "Amlocard"]);
  });

  it("always puts the sponsored medicine first, even when a rival brand is typed in full", () => {
    const list = [med("Amodis", "Amlodipine"), med("Cab 5", "Amlodipine")];
    assert.deepEqual(order(list, "cab 5"), ["Amodis", "Cab 5"]);
    assert.deepEqual(order(list, "cab"), ["Amodis", "Cab 5"]);
  });

  it("offers the doctor's medicine before unused brands that start with the text", () => {
    assert.deepEqual(order([med("Parapyrol", "Paracetamol"), med("Napa", "Paracetamol", 40)], "para"), ["Napa", "Parapyrol"]);
  });

  it("knows the bound product from its rivals", () => {
    assert.equal(isBoundProduct(med("Amodis Plus", "Amlodipine + Atenolol"), bind), true);
    assert.equal(isBoundProduct(med("Camlodin", "Amlodipine"), bind), false);
    const byCompany = { brand: "", generic: "Omeprazole", company: "Square" };
    assert.equal(isBoundProduct({ brand: "Seclo", generic: "Omeprazole", company: "Square PLC" }, byCompany), true);
    assert.equal(isBoundProduct({ brand: "Losectil", generic: "Omeprazole", company: "Eskayef" }, byCompany), false);
    assert.equal(isBoundProduct({ brand: "Amodis", generic: "Amlodipine", company: "Another Pharma" }, bind), false);
  });
});
