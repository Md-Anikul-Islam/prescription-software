/**
 * A patient's permanent number and its printed form, "P000123", which the
 * barcode on a prescription carries. Pure; the doctor app has the same rules in
 * apps/web-doctor/src/patients/patientCode.ts, so keep the two in step.
 */

const MAX_INT = 2_147_483_647;

/** 123 → "P000123". */
export const patientCode = (no: number): string => `P${String(no).padStart(6, "0")}`;

/** "P000123", "p-123" or "123" → 123; anything else (a name, a long number) → null. */
export function patientNoFrom(text: unknown): number | null {
  const m = /^p?[\s-]?0*(\d{1,10})$/i.exec(String(text ?? "").trim());
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= MAX_INT ? n : null;
}
