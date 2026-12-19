import type { Patient, RxLineDraft } from "../api/types";
import { repeatedIngredients } from "./ingredients";
import { summarizeLabHints, type LabLike } from "./labHints";

export type CdssSeverity = "high" | "medium" | "info";

export type CdssAlert = {
  id: string;
  severity: CdssSeverity;
  message: string;
};

export type CdssOptions = {
  labs?: LabLike[];
};

const PENICILLIN_RE =
  /\b(penicillin|amoxicillin|ampicillin|flucloxacillin|cloxacillin|piperacillin|benzathine|phenoxymethylpenicillin)\b/i;
const NSAID_RE =
  /\b(ibuprofen|naproxen|diclofenac|ketorolac|mefenamic|aceclofenac|aspirin|asa|nsaid)\b/i;
const SULFA_RE = /\b(sulfa|sulfamethoxazole|co-?trimoxazole)\b/i;
const WARFARIN_RE = /\b(warfarin|acenocoumarol)\b/i;
const METFORMIN_RE = /\b(metformin)\b/i;
const ACEI_RE = /\b(enalapril|ramipril|lisinopril|perindopril|captopril|ace\s*inhibitor)\b/i;
const ARB_RE = /\b(losartan|valsartan|telmisartan|olmesartan|candesartan)\b/i;
const K_SPARING_RE = /\b(spironolactone|eplerenone|amiloride)\b/i;
const QT_RE = /\b(azithromycin|clarithromycin|erythromycin|ondansetron|haloperidol|amiodarone)\b/i;
const SSRI_RE = /\b(sertraline|fluoxetine|escitalopram|paroxetine|citalopram|ssri)\b/i;
const TRAMADOL_RE = /\b(tramadol)\b/i;
const METHOTREXATE_RE = /\b(methotrexate)\b/i;
const STATIN_RE = /\b(atorvastatin|rosuvastatin|simvastatin|statin)\b/i;
const CLARITHRO_RE = /\b(clarithromycin|erythromycin)\b/i;
const AMINOGLYCOSIDE_RE = /\b(gentamicin|amikacin|tobramycin|streptomycin)\b/i;
const NSAID_STRICT_RE =
  /\b(ibuprofen|naproxen|diclofenac|ketorolac|mefenamic|aceclofenac)\b/i;

type LineHay = { line: RxLineDraft; hay: string };

function lineHay(lines: RxLineDraft[]): LineHay[] {
  return lines.map((line) => ({
    line,
    hay: `${line.brand} ${line.generic} ${line.strength || ""}`,
  }));
}

function condFlags(patient: Patient) {
  const c = (patient.conditions || []).map((x) => x.toLowerCase()).join(" | ");
  return {
    // "Pregnancy" must match — avoid requiring a word-boundary after "pregnan"
    pregnant: /pregnan|gestation|antenatal/i.test(c),
    lactation: /lactat|breast\s*feed|nursing/i.test(c),
    renal: /\bckd\b|chronic kidney|renal|dialysis|egfr|creatinine/i.test(c),
    hepatic: /hepat|cirrhosis|liver|hepatic/i.test(c),
  };
}

function push(
  out: CdssAlert[],
  seen: Set<string>,
  severity: CdssSeverity,
  id: string,
  message: string
) {
  if (seen.has(id)) return;
  seen.add(id);
  out.push({ id, severity, message });
}

/** The same active ingredient in two medicines, alone or in a combination. Needs no patient. */
export function duplicateAlerts(lines: RxLineDraft[]): CdssAlert[] {
  return repeatedIngredients(lines).map((r) => ({
    id: `dup-${r.key}`,
    severity: "medium",
    message: `Medium · Same generic “${r.name}” in ${r.lines.map((l) => [l.brand, l.strength].filter(Boolean).join(" ")).join(" and ")}`,
  }));
}

/** Phase 2 CDSS: allergy, duplicates, DDI, pregnancy/lactation, renal/hepatic, labs. */
export function evaluateCdss(
  patient: Patient | null,
  lines: RxLineDraft[],
  options: CdssOptions = {}
): CdssAlert[] {
  if (!patient) return [];
  const out: CdssAlert[] = [];
  const seen = new Set<string>();
  const allergies = (patient.allergies || []).map((a) => a.toLowerCase());
  const hasPenAllergy = allergies.some((a) => /penicillin|beta-?lactam/.test(a));
  const hasNsaidAllergy = allergies.some((a) => /nsaid|ibuprofen|aspirin|asa/.test(a));
  const hasSulfaAllergy = allergies.some((a) => /sulfa|sulfonamide/.test(a));
  const flags = condFlags(patient);
  const labHints = summarizeLabHints(options.labs || []);
  // Labs can elevate renal/hepatic caution even before the doctor ticks Flags.
  const renalActive = flags.renal || labHints.renal;
  const hepaticActive = flags.hepatic || labHints.hepatic;
  const hayLines = lineHay(lines);

  // Lab-only informational nudges (even with empty Rx)
  for (const msg of labHints.messages) {
    push(out, seen, "info", `lab-${msg}`, msg);
  }
  if (labHints.renal && !flags.renal) {
    push(
      out,
      seen,
      "info",
      "lab-suggest-ckd",
      "Info · Labs suggest renal impairment — consider ticking CKD under Flags"
    );
  }
  if (labHints.hepatic && !flags.hepatic) {
    push(
      out,
      seen,
      "info",
      "lab-suggest-hep",
      "Info · Labs suggest hepatic signal — consider ticking Hepatic impairment"
    );
  }
  if (labHints.diabetes) {
    push(
      out,
      seen,
      "info",
      "lab-glycemic",
      "Info · Glycemic labs elevated — confirm diabetes plan / metformin renal fit"
    );
  }

  if (!lines.length) {
    const rankEmpty: Record<CdssSeverity, number> = { high: 0, medium: 1, info: 2 };
    return out.sort(
      (a, b) => rankEmpty[a.severity] - rankEmpty[b.severity] || a.message.localeCompare(b.message)
    );
  }

  // Allergy / class (quick chips) + free-text allergies (substring / class hints)
  for (const { line, hay } of hayLines) {
    if (hasPenAllergy && PENICILLIN_RE.test(hay)) {
      push(
        out,
        seen,
        "high",
        `all-pen-${line.key}`,
        `High · Penicillin-class allergy risk: ${line.brand} (${line.generic})`
      );
    }
    if (hasNsaidAllergy && NSAID_RE.test(hay)) {
      push(
        out,
        seen,
        "high",
        `all-nsaid-${line.key}`,
        `High · NSAID / aspirin allergy risk: ${line.brand}`
      );
    }
    if (hasSulfaAllergy && SULFA_RE.test(hay)) {
      push(out, seen, "high", `all-sulfa-${line.key}`, `High · Sulfa allergy risk: ${line.brand}`);
    }
  }
  for (const allergy of allergies) {
    if (!allergy || allergy === "nkda" || allergy.length < 3) continue;
    const isChipClass =
      /penicillin|beta-?lactam|nsaid|ibuprofen|aspirin|asa|sulfa|sulfonamide/.test(allergy);
    for (const { line, hay } of hayLines) {
      const hayL = hay.toLowerCase();
      // Free-text: "cephalexin", "metformin", brand names, etc.
      if (hayL.includes(allergy)) {
        push(
          out,
          seen,
          "high",
          `all-text-${allergy}-${line.key}`,
          `High · Allergy “${allergy}” matches this line: ${line.brand}`
        );
        continue;
      }
      // Common rare-class wording doctors type by hand
      if (/cephalo|cefurox|ceftriax|cefixix|cephalex/.test(allergy) && /cef|cephalo/.test(hayL)) {
        push(
          out,
          seen,
          "high",
          `all-ceph-${line.key}`,
          `High · Cephalosporin allergy risk: ${line.brand}`
        );
      }
      if (!isChipClass && /quinolone|cipro|levoflox/.test(allergy) && /floxacin|cipro/.test(hayL)) {
        push(
          out,
          seen,
          "high",
          `all-fq-${line.key}`,
          `High · Quinolone allergy risk: ${line.brand}`
        );
      }
    }
  }
  // Document-only custom flags (not pregnancy/renal/hepatic patterns) → info reminder
  for (const cond of patient.conditions || []) {
    const c = cond.trim();
    if (!c) continue;
    if (/pregnan|gestation|antenatal|lactat|breast\s*feed|nursing|ckd|chronic kidney|renal|dialysis|egfr|creatinine|hepat|cirrhosis|liver|hepatic/i.test(c)) {
      continue;
    }
    push(
      out,
      seen,
      "info",
      `flag-custom-${c.toLowerCase()}`,
      `Info · Custom flag on chart: “${c}” — review manually (not in standard CDSS rules)`
    );
  }

  for (const a of duplicateAlerts(lines)) push(out, seen, a.severity, a.id, a.message);

  // Drug–drug interactions (curated BD-clinic set)
  const any = (re: RegExp) => hayLines.filter((h) => re.test(h.hay));
  const warfarin = any(WARFARIN_RE);
  const nsaids = any(NSAID_STRICT_RE);
  const aspirin = any(/\baspirin\b|\basa\b/i);
  if (warfarin.length && (nsaids.length || aspirin.length)) {
    push(
      out,
      seen,
      "high",
      "ddi-warfarin-nsaid",
      "High · Warfarin + NSAID/aspirin — bleeding risk"
    );
  }
  const aceArb = [...any(ACEI_RE), ...any(ARB_RE)];
  const kSpare = any(K_SPARING_RE);
  if (aceArb.length && kSpare.length) {
    push(
      out,
      seen,
      "high",
      "ddi-ace-k",
      "High · ACEI/ARB + potassium-sparing diuretic — hyperkalemia risk"
    );
  }
  const qt = any(QT_RE);
  if (qt.length >= 2) {
    push(
      out,
      seen,
      "medium",
      "ddi-qt",
      `Medium · Multiple QT-prolonging agents: ${qt.map((h) => h.line.brand).join(", ")}`
    );
  }
  if (any(SSRI_RE).length && any(TRAMADOL_RE).length) {
    push(
      out,
      seen,
      "high",
      "ddi-ssri-tramadol",
      "High · SSRI + tramadol — serotonin syndrome / seizure risk"
    );
  }
  if (any(METHOTREXATE_RE).length && nsaids.length) {
    push(
      out,
      seen,
      "high",
      "ddi-mtx-nsaid",
      "High · Methotrexate + NSAID — toxicity risk"
    );
  }
  if (any(STATIN_RE).length && any(CLARITHRO_RE).length) {
    push(
      out,
      seen,
      "medium",
      "ddi-statin-macro",
      "Medium · Statin + clarithromycin/erythromycin — myopathy risk"
    );
  }

  // Pregnancy / lactation
  if (flags.pregnant) {
    for (const { line, hay } of hayLines) {
      if (NSAID_STRICT_RE.test(hay) || /\baspirin\b/i.test(hay)) {
        push(
          out,
          seen,
          "high",
          `preg-nsaid-${line.key}`,
          `High · Pregnancy · avoid NSAID/aspirin near term: ${line.brand}`
        );
      }
      if (/\b(doxycycline|tetracycline|ciprofloxacin|levofloxacin|ofloxacin)\b/i.test(hay)) {
        push(
          out,
          seen,
          "high",
          `preg-abx-${line.key}`,
          `High · Pregnancy caution: ${line.brand} (${line.generic})`
        );
      }
      if (/\b(methotrexate|warfarin|ace\s*inhibitor|enalapril|ramipril|lisinopril)\b/i.test(hay)) {
        push(
          out,
          seen,
          "high",
          `preg-terat-${line.key}`,
          `High · Pregnancy · teratogenic / contraindicated class: ${line.brand}`
        );
      }
      if (/\b(metronidazole)\b/i.test(hay)) {
        push(
          out,
          seen,
          "info",
          `preg-metro-${line.key}`,
          `Info · Pregnancy · confirm trimester before metronidazole: ${line.brand}`
        );
      }
    }
  }
  if (flags.lactation) {
    for (const { line, hay } of hayLines) {
      if (/\b(codeine|tramadol|doxycycline|ciprofloxacin)\b/i.test(hay)) {
        push(
          out,
          seen,
          "medium",
          `lact-${line.key}`,
          `Medium · Lactation caution: ${line.brand}`
        );
      }
    }
  }

  // Renal / hepatic (Flags and/or abnormal labs)
  if (renalActive) {
    for (const { line, hay } of hayLines) {
      if (METFORMIN_RE.test(hay)) {
        push(
          out,
          seen,
          "high",
          `renal-met-${line.key}`,
          `High · Renal impairment · metformin — check eGFR / hold if severe CKD`
        );
      }
      if (NSAID_STRICT_RE.test(hay)) {
        push(
          out,
          seen,
          "high",
          `renal-nsaid-${line.key}`,
          `High · Renal impairment · NSAID may worsen kidney function: ${line.brand}`
        );
      }
      if (AMINOGLYCOSIDE_RE.test(hay)) {
        push(
          out,
          seen,
          "high",
          `renal-amino-${line.key}`,
          `High · Renal impairment · aminoglycoside nephrotoxicity: ${line.brand}`
        );
      }
      if (/\b(gabapentin|pregabalin|allopurinol|colchicine)\b/i.test(hay)) {
        push(
          out,
          seen,
          "medium",
          `renal-dose-${line.key}`,
          `Medium · Renal impairment · consider dose adjust: ${line.brand}`
        );
      }
    }
  }
  if (hepaticActive) {
    for (const { line, hay } of hayLines) {
      if (/\b(paracetamol|acetaminophen|napa|statin|atorvastatin|methotrexate|valproate)\b/i.test(hay)) {
        push(
          out,
          seen,
          "medium",
          `hep-${line.key}`,
          `Medium · Hepatic impairment · use caution / lower dose: ${line.brand}`
        );
      }
    }
  }

  // Extra DDI / class checks
  if (any(ACEI_RE).length && nsaids.length) {
    push(
      out,
      seen,
      "medium",
      "ddi-ace-nsaid",
      "Medium · ACEI + NSAID — renal / hyperkalemia risk (esp. with diuretic)"
    );
  }
  if (
    any(/\b(ciprofloxacin|levofloxacin|ofloxacin)\b/i).length &&
    any(WARFARIN_RE).length
  ) {
    push(
      out,
      seen,
      "medium",
      "ddi-fq-warfarin",
      "Medium · Fluoroquinolone + warfarin — monitor INR / bleeding"
    );
  }
  if (any(METFORMIN_RE).length && labHints.diabetes && labHints.renal) {
    push(
      out,
      seen,
      "high",
      "lab-met-renal",
      "High · Metformin with glycemic labs + renal signal — confirm eGFR before continue"
    );
  }

  // Pediatric weight hint
  if (patient.ageYears != null && patient.ageYears < 12 && !patient.weightKg) {
    push(
      out,
      seen,
      "info",
      "ped-weight",
      "Info · Pediatric patient · add weight (kg) for safer dosing"
    );
  }

  const rank: Record<CdssSeverity, number> = { high: 0, medium: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.message.localeCompare(b.message));
}

/** String messages for callers that only need text (high/medium block sign). */
export function cdssAlerts(
  patient: Patient | null,
  lines: RxLineDraft[],
  options: CdssOptions = {}
): string[] {
  return evaluateCdss(patient, lines, options)
    .filter((a) => a.severity === "high" || a.severity === "medium")
    .map((a) => a.message);
}

export function cdssBlockingAlerts(
  patient: Patient | null,
  lines: RxLineDraft[],
  options: CdssOptions = {}
): CdssAlert[] {
  return evaluateCdss(patient, lines, options).filter(
    (a) => a.severity === "high" || a.severity === "medium"
  );
}
