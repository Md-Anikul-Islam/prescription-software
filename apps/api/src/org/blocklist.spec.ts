import { strict as assert } from "node:assert";
import { test } from "node:test";
import { asBlockRules, companyName, genericParts, makeBlocker, type BlockRule } from "./blocklist";
import { BlockCatalog } from "./blocklist-catalog";

const tramal = { brand: "Tramal", generic: "Tramadol Hydrochloride 50 mg/ml", company: "Square Pharmaceuticals PLC, Pabna" };
const of = (kind: BlockRule["kind"], value: string) => makeBlocker([{ kind, value }]);

test("choices drop strengths, salts and plants", () => {
  assert.deepEqual(genericParts("Paracetamol + Tramadol Hydrochloride 325 mg +"), ["Paracetamol", "Tramadol"]);
  assert.deepEqual(genericParts("Amoxicillin 1 gm"), ["Amoxicillin"]);
  assert.deepEqual(genericParts("Calcium + Vitamin D3 500 mg +"), ["Calcium", "Vitamin D3"]);
  assert.equal(companyName("Square Pharmaceuticals PLC, Pabna"), "Square Pharmaceuticals");
  assert.equal(companyName("Incepta Pharmaceuticals Ltd. (Dhamrai Unit)"), "Incepta Pharmaceuticals");
  assert.equal(companyName("The ACME Laboratories Ltd."), "The ACME Laboratories");
});

test("each kind blocks only what it names", () => {
  assert.ok(of("generic", "Tramadol").blocks({ brand: "X", generic: "Paracetamol + Tramadol Hydrochloride 325 mg +" }));
  assert.ok(of("generic", "Tramadol").blocks({ brand: "Tramadol", generic: "" }));
  assert.ok(!of("generic", "Omeprazole").blocks({ brand: "Maxpro", generic: "Esomeprazole" }));
  assert.ok(!of("generic", "Paracetamol + Tramadol").blocks(tramal));
  assert.ok(of("brand", "tramal").blocks(tramal));
  assert.ok(!of("brand", "Tram").blocks(tramal));
  assert.ok(!of("brand", "Napa").blocks({ brand: "Napa Extra" }));
  assert.ok(of("brand", "Napa").blocksName("Tab. napa 500mg"));
  assert.ok(!of("brand", "Napa").blocksName("Napa Extra"));
  assert.ok(of("company", "Square Pharmaceuticals").blocks(tramal));
  assert.ok(of("term", "amad").blocks(tramal));
  assert.ok(of("term", "tramadol").blocksQuery("Tramadol"));
  assert.ok(!of("brand", "Ace").blocksQuery("aceclofenac"));
});

test("stored lists are cleaned", () => {
  assert.deepEqual(asBlockRules(undefined, [" a ", ""]), [{ kind: "term", value: "a" }]);
  assert.deepEqual(asBlockRules([{ kind: "brand", value: "Napa" }, { kind: "brand", value: "napa" }, { kind: "x", value: "y" }]), [{ kind: "brand", value: "Napa" }]);
});

test("the catalogue offers grouped choices and affected brands", () => {
  const g = (brand: string, generic: string, company: string, rows = 1) => ({ brand, generic, company, rows, forms: ["Tablet 50 mg"], rank: 1000 });
  const c = new BlockCatalog([g("Tramal", "Tramadol Hydrochloride", tramal.company, 2), g("Dol", "Paracetamol + Tramadol Hydrochloride", "Beximco Pharmaceuticals PLC."), g("Mix", "Tramadoline", "Other Ltd"), g("Mix", "Tramadol", "Other Ltd")]);
  const found = c.choices("tram");
  assert.equal(found.generics[0].value, "Tramadol");
  assert.equal(found.generics[0].count, 4);
  assert.ok(found.brands.some((b) => b.value === "Dol"));
  assert.deepEqual(c.choices("").brands, []);
  assert.deepEqual(c.blockedBrands([{ kind: "generic", value: "Tramadol" }]).sort(), ["dol", "tramal"]);
});
