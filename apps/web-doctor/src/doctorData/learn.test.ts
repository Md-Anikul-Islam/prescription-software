import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RxContentV2 } from "../editor/content";
import { newUses, usesIn } from "./learn.ts";

const line = (brand: string, over = {}) => ({ brand, generic: "", form: "tab", strength: "500 mg", ...over });
const content = (over: object) => ({ cc: [], hx: [], oe: { vitals: {}, findings: [] }, inv: [], dx: [], rx: [], plan: [], adv: [], ...over }) as unknown as RxContentV2;
const keys = (c: RxContentV2, prev?: RxContentV2) => newUses(c, { previous: prev }).map((u) => `${u.kind}:${u.key}`);

describe("what a saved prescription counts", () => {
  it("counts each medicine once, with alternates, steps and typed names", () => {
    const c = content({
      rx: [line("Napa", { medicineId: "m1", alternates: [line("Ace", { medicineId: "m2" })] }), line("Napa", { medicineId: "m1" }), line("My Syrup", { steps: [{ med: line("Seclo", { medicineId: "m3" }) }, {}] })],
    });
    assert.deepEqual(keys(c), ["med:m1", "med:m2", "med:my syrup|500 mg|tab", "med:m3"]);
  });

  it("counts terms under their section, not vitals, calculations or the patient's drugs", () => {
    const c = content({
      cc: [{ label: " Fever " }],
      hx: [{ subType: "medical", label: "DM" }, { subType: "drug", label: "Tab. Napa" }],
      oe: { vitals: { bp: "120/80" }, findings: [{ label: "MAP", termId: "calc:map" }, { label: "Anaemia" }] },
      dx: [{ label: "GERD", code: "K21.9" }],
      plan: [{ label: "TENS", kind: "physio" }],
      adv: [{ label: "x".repeat(300) }],
      fu: { texts: ["রিপোর্ট সহ আসবেন"] },
    });
    assert.deepEqual(keys(c), ["term:cc|fever", "term:hx.medical|dm", "term:oe|anaemia", "term:dx|gerd", "term:plan.physio|tens", "term:fu|রিপোর্ট সহ আসবেন"]);
    assert.deepEqual(usesIn(c).find((u) => u.key === "dx|gerd")?.data, { label: "GERD", hint: "K21.9" });
  });

  it("remembers notes under their item, and remarks one by one", () => {
    const c = content({
      cc: [{ label: "Fever", note: "At night, Tepid sponging" }],
      rx: [line("Napa", { medicineId: "m1", note: "খাওয়ার পরে, With plenty of water", steps: [{ note: "Taper slowly" }] })],
    });
    const uses = newUses(c, { knownNotes: () => ["At night"] });
    assert.deepEqual(uses.filter((u) => u.kind === "note").map((u) => u.data), [{ label: "At night", item: "Fever" }, { label: "Tepid sponging", item: "Fever" }]);
    assert.deepEqual(uses.filter((u) => u.key.startsWith("rxnote|")).map((u) => u.data.label), ["With plenty of water", "Taper slowly"]);
  });

  it("does not keep text about the patient", () => {
    const c = content({ cc: [{ label: "Fever", note: "Karim's fever chart" }], rx: [line("Napa", { medicineId: "m1", note: "Call 01711234567" })] });
    assert.deepEqual(newUses(c, { patient: { name: "Md Karim" } }).map((u) => `${u.kind}:${u.key}`), ["med:m1", "term:cc|fever"]);
  });

  it("counts only what is new when a saved prescription is corrected", () => {
    const before = content({ rx: [line("Napa", { medicineId: "m1" })], cc: [{ label: "Fever" }] });
    const after = content({ rx: [line("Napa", { medicineId: "m1" }), line("Ace", { medicineId: "m2" })], cc: [{ label: "Fever" }] });
    assert.deepEqual(keys(after, before), ["med:m2"]);
    assert.deepEqual(keys(before, before), []);
  });
});
