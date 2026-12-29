import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rankTerms } from "./rankTerms.ts";

const l = (...labels: string[]) => labels.map((label) => ({ label }));
const names = (x: { label: string }[]) => x.map((s) => s.label);

describe("rankTerms", () => {
  it("puts the text typed in full first, so Enter adds what was typed", () => {
    assert.deepEqual(names(rankTerms(l("Dry cough"), l("Cough", "Cough with sputum"), "cough")), ["Cough", "Dry cough", "Cough with sputum"]);
  });

  it("then the doctor's own by score, before presets", () => {
    assert.deepEqual(names(rankTerms(l("Fever with rash", "Fever at night"), l("Fever", "Feverish"), "fev")), ["Fever with rash", "Fever at night", "Fever", "Feverish"]);
  });

  it("puts matches inside a word last, and lists nothing twice", () => {
    assert.deepEqual(names(rankTerms(l("Headache"), l("Headache", "Ache in leg"), "ache")), ["Ache in leg", "Headache"]);
  });

  it("finds the doctor's own term by the preset's hint", () => {
    const [s] = rankTerms(l("Walk daily"), [{ label: "Walk daily", labelBn: "হাঁটবেন", hint: "hatben" }], "hat");
    assert.equal(s.labelBn, "হাঁটবেন");
  });
});

describe("rankTerms, word in the middle", () => {
  it("lists Back pain for back, pain, back pain and a single letter", () => {
    for (const q of ["back", "pain", "back pain", "b", "p"]) assert.ok(names(rankTerms([], l("Back pain", "Fever"), q)).includes("Back pain"), q);
  });
});
