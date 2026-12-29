/** Reading the free text of old medicine lines. Pure, with no imports, so it is tested on its own. */

/** "30 days" → "30d", "2 weeks" → "2w", "1 month" → "1m". Other words are kept as written; nothing stays empty. */
export function pastDuration(raw: string): string {
  const text = raw.trim();
  const m = /^(\d+)\s*(d|w|m|days?|weeks?|months?)$/i.exec(text);
  return m ? `${m[1]}${m[2][0].toLowerCase()}` : text;
}

/** True when an old dose carries its own unit ("1 tablet", "5 ml"), so none is added to it. */
export const doseHasUnit = (dose: string): boolean => /[a-z\u0980-\u09e5]/i.test(dose);

/**
 * Medicine lines of a copy kept in the browser before 20 Dec 2026, which has
 * only `medications`. That list filled in "Once daily" and 5 days when nothing
 * was recorded and dropped the unit ("1 month" became 1), so those are left
 * empty for the doctor rather than repeated as if they had been written.
 */
export function linesOfOldCopy(medications: unknown) {
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return (Array.isArray(medications) ? (medications as Record<string, unknown>[]) : []).map((m) => ({
    ...(m.medicineId ? { medicineId: String(m.medicineId) } : {}),
    brand: text(m.brand),
    generic: text(m.generic),
    strength: text(m.strength),
    dose: text(m.dose),
    frequency: m.frequency === "Once daily" ? "" : text(m.frequency),
    duration: "",
    note: text(m.instructionBn) || text(m.instruction),
  }));
}
