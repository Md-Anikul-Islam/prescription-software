import assert from "node:assert/strict";
import { test } from "node:test";
import { patientCode, patientNoFrom } from "./patient-number";

test("a number is written as P and at least six digits", () => {
  assert.equal(patientCode(7), "P000007");
  assert.equal(patientCode(1234567), "P1234567");
});

test("a scanned or typed code gives the number back", () => {
  for (const t of ["P000123", "p123", " P-000123 ", "123", "000123"]) assert.equal(patientNoFrom(t), 123);
});

test("names, empty text and numbers too long for a patient are not codes", () => {
  for (const t of ["", "Parvin", "P", "0", "P0", "99999999999", "12a", null, undefined]) assert.equal(patientNoFrom(t), null);
});
