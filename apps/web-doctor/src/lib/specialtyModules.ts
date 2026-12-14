/** Specialty clinical sheets — structured fields that seed the Rx chart. */

export type SpecialtyField = {
  id: string;
  label: string;
  kind: "text" | "select" | "chips" | "number";
  placeholder?: string;
  options?: string[];
  /** Where Apply writes this field */
  target: "complaint" | "history" | "onExamination" | "diagnosis" | "investigations" | "advice";
};

export type SpecialtyModule = {
  id: string;
  label: string;
  short: string;
  fields: SpecialtyField[];
  /** Quick investigation chips for this specialty */
  investigations?: string[];
  /** Seed phrases for diagnosis chips */
  diagnoses?: string[];
};

export const SPECIALTY_MODULES: SpecialtyModule[] = [
  {
    id: "cardiology",
    label: "Cardiology",
    short: "Cardio",
    fields: [
      {
        id: "chestPain",
        label: "Chest pain",
        kind: "select",
        options: ["None", "Typical angina", "Atypical", "Non-cardiac"],
        target: "complaint",
      },
      {
        id: "nyha",
        label: "NYHA class",
        kind: "select",
        options: ["I", "II", "III", "IV"],
        target: "onExamination",
      },
      {
        id: "rhythm",
        label: "Rhythm",
        kind: "select",
        options: ["Sinus", "AF", "Flutter", "PVC", "Other"],
        target: "onExamination",
      },
      {
        id: "murmur",
        label: "Murmur",
        kind: "text",
        placeholder: "e.g. ESM grade 2/6 at apex",
        target: "onExamination",
      },
      {
        id: "edema",
        label: "Edema",
        kind: "select",
        options: ["None", "Ankle +", "Ankle ++", "Sacral"],
        target: "onExamination",
      },
    ],
    investigations: ["ECG", "Echo", "Troponin", "Lipid profile", "CXR"],
    diagnoses: ["IHD / CAD", "Heart failure", "Hypertension", "Atrial fibrillation", "Valvular disease"],
  },
  {
    id: "diabetology",
    label: "Diabetology",
    short: "DM",
    fields: [
      {
        id: "dmType",
        label: "Type",
        kind: "select",
        options: ["T2DM", "T1DM", "GDM", "Prediabetes"],
        target: "diagnosis",
      },
      {
        id: "hba1c",
        label: "HbA1c %",
        kind: "number",
        placeholder: "e.g. 7.2",
        target: "onExamination",
      },
      {
        id: "fbs",
        label: "FBS mg/dL",
        kind: "number",
        target: "onExamination",
      },
      {
        id: "hypo",
        label: "Hypoglycemia",
        kind: "select",
        options: ["None", "Occasional", "Frequent"],
        target: "history",
      },
      {
        id: "foot",
        label: "Foot exam",
        kind: "select",
        options: ["Normal", "Ulcer risk", "Ulcer present", "Neuropathy"],
        target: "onExamination",
      },
    ],
    investigations: ["HbA1c", "FBS", "2h PPBS", "Lipid profile", "Urine ACR", "Creatinine"],
    diagnoses: ["T2DM — uncontrolled", "T2DM — stable", "Diabetic neuropathy", "Diabetic nephropathy"],
  },
  {
    id: "gynecology",
    label: "Gynecology",
    short: "Gynae",
    fields: [
      {
        id: "lmp",
        label: "LMP",
        kind: "text",
        placeholder: "YYYY-MM-DD or days ago",
        target: "history",
      },
      {
        id: "parity",
        label: "Parity",
        kind: "text",
        placeholder: "G_P_A_",
        target: "history",
      },
      {
        id: "cycle",
        label: "Cycle",
        kind: "select",
        options: ["Regular", "Irregular", "Amenorrhea", "Menorrhagia"],
        target: "complaint",
      },
      {
        id: "pv",
        label: "P/V findings",
        kind: "text",
        placeholder: "Cervix / uterus / adnexa",
        target: "onExamination",
      },
      {
        id: "usg",
        label: "USG note",
        kind: "text",
        target: "investigations",
      },
    ],
    investigations: ["USG pelvis", "Urine pregnancy", "CBC", "Pap smear", "Hormonal assay"],
    diagnoses: ["PCOS", "PID", "DUB", "Fibroid uterus", "Pregnancy — antenatal check"],
  },
  {
    id: "pediatrics",
    label: "Pediatrics",
    short: "Peds",
    fields: [
      {
        id: "growth",
        label: "Growth",
        kind: "select",
        options: ["Appropriate", "Underweight", "Stunted", "Overweight"],
        target: "onExamination",
      },
      {
        id: "vaccination",
        label: "Vaccination",
        kind: "select",
        options: ["Up to date", "Partial", "Unknown", "Deferred"],
        target: "history",
      },
      {
        id: "dev",
        label: "Development",
        kind: "select",
        options: ["Age-appropriate", "Delayed milestones", "Regression"],
        target: "onExamination",
      },
      {
        id: "feeding",
        label: "Feeding",
        kind: "text",
        placeholder: "Breast / formula / weaning",
        target: "history",
      },
    ],
    investigations: ["CBC", "CRP", "CXR", "Urine R/E", "Stool R/E"],
    diagnoses: ["ARI", "AGE", "Viral fever", "Otitis media", "Failure to thrive"],
  },
  {
    id: "dentistry",
    label: "Dentistry",
    short: "Dental",
    fields: [
      {
        id: "tooth",
        label: "Tooth / FDI",
        kind: "text",
        placeholder: "e.g. 36, 46",
        target: "complaint",
      },
      {
        id: "pain",
        label: "Pain",
        kind: "select",
        options: ["None", "Mild", "Moderate", "Severe", "Night pain"],
        target: "complaint",
      },
      {
        id: "caries",
        label: "Caries / lesion",
        kind: "text",
        target: "onExamination",
      },
      {
        id: "perio",
        label: "Periodontium",
        kind: "select",
        options: ["Healthy", "Gingivitis", "Periodontitis"],
        target: "onExamination",
      },
    ],
    investigations: ["IOPA X-ray", "OPG"],
    diagnoses: ["Dental caries", "Pulpitis", "Periodontitis", "Abscess", "Impacted tooth"],
  },
  {
    id: "ophthalmology",
    label: "Ophthalmology",
    short: "Eye",
    fields: [
      {
        id: "vaOd",
        label: "VA OD",
        kind: "text",
        placeholder: "6/6",
        target: "onExamination",
      },
      {
        id: "vaOs",
        label: "VA OS",
        kind: "text",
        placeholder: "6/6",
        target: "onExamination",
      },
      {
        id: "iop",
        label: "IOP",
        kind: "text",
        placeholder: "mmHg OD/OS",
        target: "onExamination",
      },
      {
        id: "fundus",
        label: "Fundus",
        kind: "text",
        target: "onExamination",
      },
    ],
    investigations: ["Refraction", "Fundus photo", "OCT", "Visual field"],
    diagnoses: ["Refractive error", "Cataract", "Glaucoma suspect", "Conjunctivitis", "DR screening"],
  },
  {
    id: "ent",
    label: "ENT",
    short: "ENT",
    fields: [
      {
        id: "ear",
        label: "Ear",
        kind: "text",
        placeholder: "TM / discharge / hearing",
        target: "onExamination",
      },
      {
        id: "nose",
        label: "Nose",
        kind: "text",
        placeholder: "Septum / turbinate / polyps",
        target: "onExamination",
      },
      {
        id: "throat",
        label: "Throat",
        kind: "text",
        placeholder: "Tonsils / pharynx",
        target: "onExamination",
      },
      {
        id: "neck",
        label: "Neck nodes",
        kind: "select",
        options: ["Not palpable", "Cervical LAD", "Thyroid nodule"],
        target: "onExamination",
      },
    ],
    investigations: ["PTA", "Tympanometry", "X-ray PNS", "Nasopharyngoscopy"],
    diagnoses: ["AOM", "CSOM", "Allergic rhinitis", "Tonsillitis", "DNS"],
  },
  {
    id: "oncology",
    label: "Oncology",
    short: "Onco",
    fields: [
      {
        id: "site",
        label: "Primary site",
        kind: "text",
        target: "diagnosis",
      },
      {
        id: "tnm",
        label: "TNM",
        kind: "text",
        placeholder: "e.g. T2N1M0",
        target: "diagnosis",
      },
      {
        id: "ps",
        label: "ECOG PS",
        kind: "select",
        options: ["0", "1", "2", "3", "4"],
        target: "onExamination",
      },
      {
        id: "intent",
        label: "Intent",
        kind: "select",
        options: ["Curative", "Adjuvant", "Palliative", "Surveillance"],
        target: "advice",
      },
    ],
    investigations: ["Biopsy", "CT C/A/P", "PET-CT", "Tumor markers", "CBC", "LFT"],
    diagnoses: ["Ca breast", "Ca cervix", "Ca lung", "Lymphoma", "Metastatic disease"],
  },
  {
    id: "dermatology",
    label: "Dermatology",
    short: "Derm",
    fields: [
      {
        id: "lesion",
        label: "Lesion type",
        kind: "select",
        options: ["Macule", "Papule", "Plaque", "Vesicle", "Pustule", "Ulcer", "Nodule"],
        target: "onExamination",
      },
      {
        id: "distribution",
        label: "Distribution",
        kind: "text",
        placeholder: "Face / trunk / flexures…",
        target: "onExamination",
      },
      {
        id: "itch",
        label: "Itch",
        kind: "select",
        options: ["None", "Mild", "Severe", "Night"],
        target: "complaint",
      },
    ],
    investigations: ["Skin scraping", "Biopsy", "KOH mount"],
    diagnoses: ["Eczema", "Psoriasis", "Tinea", "Acne vulgaris", "Scabies"],
  },
  {
    id: "rheumatology",
    label: "Rheumatology",
    short: "Rheum",
    fields: [
      {
        id: "joints",
        label: "Joints involved",
        kind: "text",
        placeholder: "MCP, PIP, knees…",
        target: "onExamination",
      },
      {
        id: "morning",
        label: "Morning stiffness (min)",
        kind: "number",
        target: "history",
      },
      {
        id: "symmetry",
        label: "Pattern",
        kind: "select",
        options: ["Symmetric", "Asymmetric", "Axial", "Oligo"],
        target: "onExamination",
      },
    ],
    investigations: ["ESR", "CRP", "RF", "Anti-CCP", "ANA", "X-ray hands"],
    diagnoses: ["RA", "OA", "Axial SpA", "Gout", "SLE"],
  },
  {
    id: "neurology",
    label: "Neurology",
    short: "Neuro",
    fields: [
      {
        id: "gcs",
        label: "GCS",
        kind: "text",
        placeholder: "15/15",
        target: "onExamination",
      },
      {
        id: "power",
        label: "Power",
        kind: "text",
        placeholder: "UL/LL MRC",
        target: "onExamination",
      },
      {
        id: "reflex",
        label: "Reflexes",
        kind: "text",
        target: "onExamination",
      },
      {
        id: "plantars",
        label: "Plantars",
        kind: "select",
        options: ["Bilateral flexor", "Extensor R", "Extensor L", "Extensor bilat"],
        target: "onExamination",
      },
    ],
    investigations: ["CT brain", "MRI brain", "EEG", "NCS/EMG"],
    diagnoses: ["Migraine", "Stroke / CVA", "Seizure disorder", "Neuropathy", "Parkinsonism"],
  },
  {
    id: "gastro",
    label: "Gastroenterology",
    short: "GI",
    fields: [
      {
        id: "abdomen",
        label: "Abdomen",
        kind: "text",
        placeholder: "Soft / tender / organomegaly",
        target: "onExamination",
      },
      {
        id: "bowel",
        label: "Bowel habit",
        kind: "select",
        options: ["Normal", "Diarrhea", "Constipation", "Mixed", "Melena"],
        target: "history",
      },
      {
        id: "jaundice",
        label: "Jaundice",
        kind: "select",
        options: ["None", "Mild", "Marked"],
        target: "onExamination",
      },
    ],
    investigations: ["LFT", "USG abdomen", "HBsAg", "Anti-HCV", "Endoscopy", "Stool R/E"],
    diagnoses: ["GERD", "IBS", "Chronic hepatitis", "PUD", "NAFLD"],
  },
  {
    id: "nephrology",
    label: "Nephrology",
    short: "Renal",
    fields: [
      {
        id: "edemaN",
        label: "Edema",
        kind: "select",
        options: ["None", "Pedal", "Facial", "Anasarca"],
        target: "onExamination",
      },
      {
        id: "urine",
        label: "Urine",
        kind: "text",
        placeholder: "Color / frothy / hematuria",
        target: "complaint",
      },
      {
        id: "creatinine",
        label: "Creatinine",
        kind: "number",
        placeholder: "mg/dL",
        target: "onExamination",
      },
    ],
    investigations: ["Creatinine", "eGFR", "Urine R/E", "Urine ACR", "USG KUB", "Electrolytes"],
    diagnoses: ["CKD", "AKI", "Nephrotic syndrome", "UTI", "Nephrolithiasis"],
  },
  {
    id: "orthopedics",
    label: "Orthopedics",
    short: "Ortho",
    fields: [
      {
        id: "siteO",
        label: "Site",
        kind: "text",
        placeholder: "Knee / lumbar / shoulder…",
        target: "complaint",
      },
      {
        id: "rom",
        label: "ROM",
        kind: "text",
        placeholder: "Full / restricted / painful arc",
        target: "onExamination",
      },
      {
        id: "swelling",
        label: "Swelling",
        kind: "select",
        options: ["None", "Mild", "Marked", "Effusion"],
        target: "onExamination",
      },
      {
        id: "neurovasc",
        label: "Neurovascular",
        kind: "select",
        options: ["Intact", "Sensory deficit", "Motor deficit", "Vascular concern"],
        target: "onExamination",
      },
    ],
    investigations: ["X-ray", "MRI", "USG joint", "CRP", "Uric acid"],
    diagnoses: ["OA knee", "Lumbago / disc", "Fracture", "Sprain", "Frozen shoulder"],
  },
  {
    id: "pulmonology",
    label: "Pulmonology",
    short: "Chest",
    fields: [
      {
        id: "breath",
        label: "Breath sounds",
        kind: "text",
        placeholder: "Vesicular / wheeze / crackles",
        target: "onExamination",
      },
      {
        id: "spo2",
        label: "SpO₂ %",
        kind: "number",
        target: "onExamination",
      },
      {
        id: "smoking",
        label: "Smoking",
        kind: "select",
        options: ["Never", "Ex", "Current"],
        target: "history",
      },
    ],
    investigations: ["CXR", "Spirometry", "CBC", "Sputum AFB", "CT chest"],
    diagnoses: ["Bronchial asthma", "COPD", "CAP", "TB suspect", "Pleural effusion"],
  },
  {
    id: "psychiatry",
    label: "Psychiatry",
    short: "Psych",
    fields: [
      {
        id: "mood",
        label: "Mood",
        kind: "select",
        options: ["Euthymic", "Depressed", "Anxious", "Irritable", "Elevated"],
        target: "onExamination",
      },
      {
        id: "sleep",
        label: "Sleep",
        kind: "select",
        options: ["Normal", "Insomnia", "Hypersomnia", "Fragmented"],
        target: "history",
      },
      {
        id: "risk",
        label: "Risk",
        kind: "select",
        options: ["None", "Self-harm ideation", "Active plan", "Aggression"],
        target: "onExamination",
      },
    ],
    investigations: ["TSH", "CBC", "B12", "Drug screen"],
    diagnoses: ["MDD", "GAD", "Panic disorder", "Schizophrenia", "Substance use"],
  },
];

export function specialtyById(id: string) {
  return SPECIALTY_MODULES.find((m) => m.id === id) || null;
}

export type SpecialtyValues = Record<string, string>;

export type ChartPatch = {
  complaint?: string;
  history?: string;
  onExamination?: string;
  diagnosis?: string;
  investigations?: string;
  advice?: string;
};

function appendLine(existing: string, line: string): string {
  const e = (existing || "").trim();
  const l = line.trim();
  if (!l) return e;
  if (!e) return l;
  if (e.toLowerCase().includes(l.toLowerCase())) return e;
  return `${e}\n${l}`;
}

/** Build chart patch from specialty field values. */
export function buildSpecialtyPatch(
  mod: SpecialtyModule,
  values: SpecialtyValues,
  opts?: { appendInvestigations?: string[]; appendDiagnosis?: string }
): ChartPatch {
  const buckets: Record<SpecialtyField["target"], string[]> = {
    complaint: [],
    history: [],
    onExamination: [],
    diagnosis: [],
    investigations: [],
    advice: [],
  };

  for (const f of mod.fields) {
    const raw = String(values[f.id] || "").trim();
    if (!raw || raw === "None") continue;
    buckets[f.target].push(`${f.label}: ${raw}`);
  }

  for (const inv of opts?.appendInvestigations || []) {
    const s = inv.trim();
    if (s) buckets.investigations.push(s);
  }
  if (opts?.appendDiagnosis?.trim()) {
    buckets.diagnosis.push(opts.appendDiagnosis.trim());
  }

  const patch: ChartPatch = {};
  const map: Array<[keyof ChartPatch, SpecialtyField["target"]]> = [
    ["complaint", "complaint"],
    ["history", "history"],
    ["onExamination", "onExamination"],
    ["diagnosis", "diagnosis"],
    ["investigations", "investigations"],
    ["advice", "advice"],
  ];
  for (const [key, target] of map) {
    if (buckets[target].length) {
      patch[key] = buckets[target].join("; ");
    }
  }
  return patch;
}

export function mergePatchInto(
  current: ChartPatch,
  patch: ChartPatch
): ChartPatch {
  return {
    complaint: patch.complaint ? appendLine(current.complaint || "", patch.complaint) : current.complaint,
    history: patch.history ? appendLine(current.history || "", patch.history) : current.history,
    onExamination: patch.onExamination
      ? appendLine(current.onExamination || "", patch.onExamination)
      : current.onExamination,
    diagnosis: patch.diagnosis ? appendLine(current.diagnosis || "", patch.diagnosis) : current.diagnosis,
    investigations: patch.investigations
      ? appendLine(current.investigations || "", patch.investigations)
      : current.investigations,
    advice: patch.advice ? appendLine(current.advice || "", patch.advice) : current.advice,
  };
}
