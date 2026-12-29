/** Stable id of the catalog plan used when a doctor registers and chooses no plan. */
export const FREE_PLAN_ID = "plan-free-seed";

/** Chamber created for a self-registered doctor. Never the clinic name. */
export const DEFAULT_CHAMBER_NAME = "Default chamber";

export const FREE_PLAN_DESCRIPTION =
  "A tour of Clinical OS. Look around the clinic. Clinical work needs a paid plan.";
export const FREE_PLAN_DESCRIPTION_BN =
  "ক্লিনিক্যাল ওএস ঘুরে দেখার প্ল্যান। ক্লিনিকের কাজের জন্য পেইড প্ল্যান লাগবে।";

/** Feature keys shared by SubscriptionPlan.features JSON and org.controls /org/public. */

export const PLAN_FEATURE_KEYS = [
  "helper",
  "helperDiagnose",
  "library",
  "dictation",
  "anatomy3d",
  "medicineSearch",
  "prescriptionSign",
  "patientRegister",
  "queue",
  "share",
  "print",
  "syncPush",
  "appointments",
  "printProfiles",
  "assistants",
  "chambers",
  "doctorItems",
  "eyeGlass",
  "dentalChart",
  "dietChart",
  "physiotherapy",
  "whatsapp",
  "queueScreen",
  "visitFees",
  "assistantPresence",
  "dayClose",
] as const;

export type PlanFeatureKey = (typeof PLAN_FEATURE_KEYS)[number];

export type PlanFeatures = Record<PlanFeatureKey, boolean>;

export const ALL_FEATURES_ON: PlanFeatures = {
  helper: true,
  helperDiagnose: true,
  library: true,
  dictation: true,
  anatomy3d: true,
  medicineSearch: true,
  prescriptionSign: true,
  patientRegister: true,
  queue: true,
  share: true,
  print: true,
  syncPush: true,
  appointments: true,
  printProfiles: true,
  assistants: true,
  chambers: true,
  doctorItems: true,
  eyeGlass: true,
  dentalChart: true,
  dietChart: true,
  physiotherapy: true,
  whatsapp: true,
  queueScreen: true,
  visitFees: true,
  assistantPresence: true,
  dayClose: true,
};

/**
 * Free plan is a tour. Clinical actions stay off.
 * Library stays on so the doctor can read. Chambers stay on so the doctor
 * can rename Default chamber and add chambers.
 */
export const FREE_PLAN_FEATURES: PlanFeatures = {
  helper: false,
  helperDiagnose: false,
  library: true,
  dictation: false,
  anatomy3d: false,
  medicineSearch: false,
  prescriptionSign: false,
  patientRegister: false,
  queue: false,
  share: false,
  print: false,
  syncPush: false,
  appointments: false,
  printProfiles: false,
  assistants: false,
  chambers: true,
  doctorItems: false,
  eyeGlass: false,
  dentalChart: false,
  dietChart: false,
  physiotherapy: false,
  whatsapp: false,
  queueScreen: false,
  visitFees: false,
  assistantPresence: false,
  dayClose: false,
};

export const ALL_FEATURES_OFF: PlanFeatures = {
  helper: false,
  helperDiagnose: false,
  library: false,
  dictation: false,
  anatomy3d: false,
  medicineSearch: false,
  prescriptionSign: false,
  patientRegister: false,
  queue: false,
  share: false,
  print: false,
  syncPush: false,
  appointments: false,
  printProfiles: false,
  assistants: false,
  chambers: false,
  doctorItems: false,
  eyeGlass: false,
  dentalChart: false,
  dietChart: false,
  physiotherapy: false,
  whatsapp: false,
  queueScreen: false,
  visitFees: false,
  assistantPresence: false,
  dayClose: false,
};

export function asPlanFeatures(raw: unknown, fallback: PlanFeatures = ALL_FEATURES_ON): PlanFeatures {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...fallback };
  for (const key of PLAN_FEATURE_KEYS) {
    if (typeof src[key] === "boolean") out[key] = src[key] as boolean;
  }
  return out;
}

/** True when stored plan JSON is missing any shared feature key. */
export function planFeaturesIncomplete(raw: unknown): boolean {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return PLAN_FEATURE_KEYS.some((key) => typeof src[key] !== "boolean");
}

export function andFeatures(a: PlanFeatures, b: PlanFeatures): PlanFeatures {
  const out = { ...ALL_FEATURES_OFF };
  for (const key of PLAN_FEATURE_KEYS) {
    out[key] = a[key] === true && b[key] === true;
  }
  return out;
}

export function inviteCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 8; i += 1) {
    s += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return s;
}
