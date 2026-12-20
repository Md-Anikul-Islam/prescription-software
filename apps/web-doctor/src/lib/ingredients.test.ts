import assert from "node:assert/strict";
import { test } from "node:test";
import { ingredientsOf, repeatedIngredients, sharedWith } from "./ingredients.ts";

const keys = (g: string) => ingredientsOf(g).map((i) => i.key);

test("splits combinations and reads names past salts, brackets and strengths", () => {
  assert.deepEqual(keys("Paracetamol + Caffeine"), ["paracetamol", "caffeine"]);
  assert.deepEqual(keys("Paracetamol (Acetaminophen) 500 mg"), ["paracetamol"]);
  assert.deepEqual(keys("Diclofenac Sodium"), keys("diclofenac potassium"));
  assert.deepEqual(keys("Amoxicillin Trihydrate/Clavulanate Potassium"), ["amoxicillin", "clavulanic acid"]);
  assert.deepEqual(keys(""), []);
});

test("different medicines stay different", () => {
  assert.notDeepEqual(keys("Potassium Chloride"), keys("Sodium Chloride"));
  assert.notDeepEqual(keys("Vitamin B1"), keys("Vitamin B12"));
  assert.notDeepEqual(keys("Omeprazole"), keys("Esomeprazole"));
});

test("finds the medicines already written with the same ingredient, in any place", () => {
  const napa = { brand: "Napa", generic: "Paracetamol" };
  const seclo = { brand: "Seclo", generic: "Omeprazole" };
  const typed = { brand: "Something", generic: "" };
  const all = [seclo, napa, typed];
  assert.deepEqual(sharedWith("Caffeine + Paracetamol", all), { names: ["Paracetamol"], lines: [napa] });
  assert.deepEqual(sharedWith("", all).lines, []);
  assert.deepEqual(repeatedIngredients(all), []);
  const extra = { brand: "Napa Extra", generic: "Caffeine + Paracetamol" };
  assert.deepEqual(repeatedIngredients([...all, extra]).map((r) => [r.name, r.lines]), [["Paracetamol", [napa, extra]]]);
});
