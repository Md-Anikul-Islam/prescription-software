import assert from "node:assert/strict";
import { test } from "node:test";
import { BLANK, CERTIFICATE_TYPES, fillWording, PLACES, STANDARD, type Facts } from "./templates.ts";

const facts: Facts = {
  name: "Rina <Akter>",
  age: 34,
  sex: "female",
  address: "",
  code: "P000012",
  date: "28/12/2026",
  diagnosis: ["Enteric fever"],
  complaints: [],
  investigations: ["CBC"],
  medicines: ["Tab. Napa 500 mg", "Cap. Seclo 20 mg"],
  conditions: [],
  allergies: [],
};

test("every standard wording is filled, with a line where nothing is recorded", () => {
  for (const type of CERTIFICATE_TYPES) {
    const { html } = fillWording(STANDARD[type], facts);
    assert.ok(!html.includes("{{"), type);
    assert.ok(html.includes("Rina &lt;Akter&gt;"), type);
    assert.ok(html.includes(BLANK), type);
  }
});

test("the words follow the patient's sex, and no sex is guessed", () => {
  const w = { title: "", html: "{{patient.heShe}} {{patient.hisHer}} {{patient.sex}}" };
  assert.equal(fillWording(w, facts).html, "She her female");
  assert.equal(fillWording(w, { ...facts, sex: "Male" }).html, "He his male");
  assert.equal(fillWording(w, { ...facts, sex: "" }).html, `The patient their ${BLANK}`);
});

test("medicines on their own line become a list; an unknown place stays", () => {
  assert.equal(fillWording({ title: "", html: "<p>{{medicines}}</p>{{foo}}" }, facts).html, "<ol><li><p>Tab. Napa 500 mg</p></li><li><p>Cap. Seclo 20 mg</p></li></ol>{{foo}}");
});

test("every place offered in the editor is one that is filled", () => {
  for (const p of PLACES) assert.ok(!fillWording({ title: "", html: `{{${p.key}}}` }, facts).html.includes("{{"), p.key);
});
