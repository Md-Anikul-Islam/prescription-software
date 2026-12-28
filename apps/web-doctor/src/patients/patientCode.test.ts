import assert from "node:assert/strict";
import { test } from "node:test";
import { isPatientBarcode, patientCode, patientNoFrom } from "./patientCode.ts";

// The same cases as apps/api/src/patients/patient-number.spec.ts.
test("a number is written as P and at least six digits, and read back", () => {
  assert.equal(patientCode(7), "P000007");
  assert.equal(patientCode(1234567), "P1234567");
  assert.equal(patientCode(undefined), "");
  for (const t of ["P000123", "p123", " P-000123 ", "123", "000123"]) assert.equal(patientNoFrom(t), 123);
  for (const t of ["", "Parvin", "P", "0", "P0", "99999999999", "12a", null, undefined]) assert.equal(patientNoFrom(t), null);
});

test("a medicine box or a bare number is not a patient's barcode", () => {
  assert.equal(isPatientBarcode("P000123"), true);
  for (const t of ["8941100500123", "000123", "P12", "PARACETAMOL"]) assert.equal(isPatientBarcode(t), false);
});
