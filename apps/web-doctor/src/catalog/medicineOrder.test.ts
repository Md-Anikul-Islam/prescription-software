import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { activeBinds, isBoundProduct, orderMedicines, sponsoredFirst } from "./medicineOrder.ts";

const bind = { brand: "Amodis", generic: "Amlodipine", company: "Square" };
const med = (brand: string, generic: string, own = 0) => ({ brand, generic, company: "", own });
const order = (list: ReturnType<typeof med>[], q: string) =>
  orderMedicines(list, q, { sponsored: (m) => isBoundProduct(m, bind), own: (m) => m.own }).map((m) => m.brand);

// The same cases as apps/api/src/medicines/medicine-order.spec.ts: online and offline must agree.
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

  it("suggests one product of each sponsor in turn, the sponsor's own only", () => {
    const seclo = { brand: "Seclo", generic: "Omeprazole", company: "Square" };
    const list = [med("Amodis", "Amlodipine"), med("Amodis 10", "Amlodipine"), med("Losectil", "Omeprazole"), med("Seclo", "Omeprazole"), { ...med("Seclo", "Omeprazole"), company: "Copycat" }];
    assert.deepEqual(sponsoredFirst(list, [bind, seclo]).map((m) => m.brand), ["Amodis", "Seclo", "Amodis 10"]);
    assert.deepEqual(sponsoredFirst(list, []), []);
  });

  it("uses a bind only for a related search", () => {
    assert.equal(activeBinds([bind], "amlo", []).length, 1);
    assert.equal(activeBinds([bind], "cab", [med("Cab 5", "Amlodipine Besilate")]).length, 1);
    assert.equal(activeBinds([bind], "napa", [med("Napa", "Paracetamol")]).length, 0);
  });
});
