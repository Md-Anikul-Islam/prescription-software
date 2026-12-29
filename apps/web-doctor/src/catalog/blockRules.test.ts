import assert from "node:assert/strict";
import { it } from "node:test";
import { asBlockRules, makeBlocker, overRxLimit, withoutBlocked, type BlockLine, type BlockRule } from "./blockRules.ts";

const of = (kind: BlockRule["kind"], value: string, affected: string[] = []) => makeBlocker([{ kind, value }], affected);

it("reads rules, or the terms of an older server", () => {
  assert.deepEqual(asBlockRules(undefined, ["tramadol"]), [{ kind: "term", value: "tramadol" }]);
  assert.deepEqual(asBlockRules([], ["stale"]), []);
});

it("matches medicines by what they are, not by the query", () => {
  const b = of("term", "tramadol");
  assert.equal(b.blocksQuery("tram"), false);
  assert.equal(b.blocks({ brand: "Tramal", generic: "Tramadol Hydrochloride" }), true);
  assert.equal(of("generic", "Omeprazole").blocksGeneric("Esomeprazole"), false);
  assert.equal(of("company", "Square Pharmaceuticals").blocks({ company: "Square Pharmaceuticals PLC, Pabna" }), true);
});

it("matches names typed by hand", () => {
  const b = of("generic", "Tramadol", ["tramal"]);
  for (const n of ["Tramadol 50", "tramal", "Cap. Tramal 50 mg", "Napa 500 mg / Cap. Tramal"]) assert.equal(b.blocksName(n), true, n);
  assert.equal(b.blocksName("Napa"), false);
  assert.equal(of("brand", "Napa").blocksName("Napa Extend"), false);
});

it("leaves blocked medicines out of copied lines", () => {
  const m = (brand: string) => ({ brand, generic: "" });
  const lines: BlockLine[] = [m("Bad"), { ...m("Good"), alternates: [m("Bad")] }, { ...m("Fine"), steps: [{}, { med: m("Worse") }, {}] }, { ...m("Ok"), steps: [{ med: m("Bad") }] }];
  const r = withoutBlocked(lines, (x) => x.brand === "Bad" || x.brand === "Worse");
  assert.deepEqual(r.lines, [m("Good"), { ...m("Fine"), steps: [{}] }, m("Ok")]);
  assert.deepEqual(r.dropped, ["Bad", "Worse"]);
});

it("reports too many medicines", () => {
  assert.equal(overRxLimit([{ brand: "a" }, { brand: " " }], 1), "");
  assert.match(overRxLimit([{ brand: "a" }, { brand: "b" }], 1), /up to 1 medicine\. Remove 1/);
});
