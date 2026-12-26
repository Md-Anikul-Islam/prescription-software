/** Patient groups read from written conditions or diagnoses. Pure, with no imports, so it is tested on its own. */
export function conditionFlags(conditions: readonly string[] | undefined) {
  const c = (conditions ?? []).map((x) => x.toLowerCase()).join(" | ");
  return {
    // "Pregnancy" must match — avoid requiring a word-boundary after "pregnan"
    pregnant: /pregnan|gestation|antenatal/i.test(c),
    lactation: /lactat|breast\s*feed|nursing/i.test(c),
    renal: /\bckd\b|chronic kidney|renal|dialysis|egfr|creatinine/i.test(c),
    hepatic: /hepat|cirrhosis|liver|hepatic/i.test(c),
  };
}
