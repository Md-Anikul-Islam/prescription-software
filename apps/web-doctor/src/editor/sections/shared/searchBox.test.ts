import assert from "node:assert/strict";
import { test } from "node:test";
import { capitalFirst } from "./searchBox.ts";

test("the first letter typed becomes a capital, the rest stays", () => {
  assert.equal(capitalFirst("fever"), "Fever");
  assert.equal(capitalFirst("cBC"), "CBC");
  assert.equal(capitalFirst("dry cough"), "Dry cough");
  assert.equal(capitalFirst(" fever"), " Fever");
});

test("Bangla, numbers and empty text are left alone", () => {
  for (const t of ["", "জ্বর", "24h urine", "Fever"]) assert.equal(capitalFirst(t), t);
});
