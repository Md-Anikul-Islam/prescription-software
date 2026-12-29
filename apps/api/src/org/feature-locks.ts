import { ServiceUnavailableException } from "@nestjs/common";
import type { PlanFeatureKey } from "../billing/plan-features";

/** Every clinic lock. `field` is the name stored in org.controls.v1. */
export const FEATURE_FLAGS = [
  { key: "helper", field: "helperEnabled" },
  { key: "helperDiagnose", field: "helperDiagnoseEnabled" },
  { key: "library", field: "libraryEnabled" },
  { key: "dictation", field: "dictationEnabled" },
  { key: "anatomy3d", field: "anatomy3dEnabled" },
  { key: "medicineSearch", field: "medicineSearchEnabled" },
  { key: "prescriptionSign", field: "prescriptionSignEnabled" },
  { key: "patientRegister", field: "patientRegisterEnabled" },
  { key: "queue", field: "queueEnabled" },
  { key: "share", field: "shareEnabled" },
  { key: "print", field: "printEnabled" },
  { key: "syncPush", field: "syncPushEnabled" },
  { key: "appointments", field: "appointmentsEnabled" },
  { key: "printProfiles", field: "printProfilesEnabled" },
  { key: "assistants", field: "assistantsEnabled" },
  { key: "chambers", field: "chambersEnabled" },
  { key: "doctorItems", field: "doctorItemsEnabled" },
  { key: "eyeGlass", field: "eyeGlassEnabled" },
  { key: "dentalChart", field: "dentalChartEnabled" },
  { key: "dietChart", field: "dietChartEnabled" },
  { key: "physiotherapy", field: "physiotherapyEnabled" },
  { key: "whatsapp", field: "whatsappEnabled" },
  { key: "queueScreen", field: "queueScreenEnabled" },
  { key: "visitFees", field: "visitFeesEnabled" },
  { key: "assistantPresence", field: "assistantPresenceEnabled" },
  { key: "dayClose", field: "dayCloseEnabled" },
] as const;

export type FeatureKey = (typeof FEATURE_FLAGS)[number]["key"];
export type FeatureField = (typeof FEATURE_FLAGS)[number]["field"];
export type FeatureFlags = Record<FeatureField, boolean>;

export const FEATURE_KEYS = FEATURE_FLAGS.map((f) => f.key) as FeatureKey[];

/** false locks that feature for one clinic or one doctor. Missing means no extra lock. */
export type FeatureScopeLocks = {
  clinics: Record<string, Partial<Record<FeatureKey, boolean>>>;
  doctors: Record<string, Partial<Record<FeatureKey, boolean>>>;
};

const KEY_SET = new Set<string>(FEATURE_KEYS);
const ID = /^[0-9a-zA-Z-]{8,64}$/;

export function readFeatureFlags(raw: Record<string, unknown> | null | undefined): FeatureFlags {
  const src = raw || {};
  const out = {} as FeatureFlags;
  for (const { field } of FEATURE_FLAGS) out[field] = src[field] !== false;
  return out;
}

function asLockMap(raw: unknown): Record<string, Partial<Record<FeatureKey, boolean>>> {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, Partial<Record<FeatureKey, boolean>>> = {};
  for (const [id, value] of Object.entries(src).slice(0, 500)) {
    if (!ID.test(id) || !value || typeof value !== "object") continue;
    const locks: Partial<Record<FeatureKey, boolean>> = {};
    for (const [key, on] of Object.entries(value as Record<string, unknown>)) {
      if (KEY_SET.has(key) && on === false) locks[key as FeatureKey] = false;
    }
    if (Object.keys(locks).length) out[id] = locks;
  }
  return out;
}

export function asScopeLocks(raw: unknown): FeatureScopeLocks {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { clinics: asLockMap(src.clinics), doctors: asLockMap(src.doctors) };
}

export function scopeLocksFeature(
  locks: FeatureScopeLocks,
  key: FeatureKey,
  user?: { id?: string; role?: string; clinicId?: string | null } | null,
): boolean {
  if (!user) return false;
  if (user.clinicId && locks.clinics[user.clinicId]?.[key] === false) return true;
  if (user.role === "DOCTOR" && user.id && locks.doctors[user.id]?.[key] === false) return true;
  return false;
}

/** Apply clinic and doctor locks on top of flags that already include the plan. */
export function applyScopeLocks<T extends FeatureFlags & { featureScopeLocks: FeatureScopeLocks }>(
  controls: T,
  user?: { id?: string; role?: string; clinicId?: string | null } | null,
): T {
  const next = { ...controls };
  for (const { key, field } of FEATURE_FLAGS) {
    if (scopeLocksFeature(controls.featureScopeLocks, key, user)) next[field] = false;
  }
  return next;
}

export function featureOn(controls: FeatureFlags, key: FeatureKey): boolean {
  const field = FEATURE_FLAGS.find((f) => f.key === key)?.field;
  return field ? controls[field] !== false : true;
}

export function assertFeature(controls: FeatureFlags, key: FeatureKey, message: string) {
  if (!featureOn(controls, key)) throw new ServiceUnavailableException(message);
}

export function publicFeatures(controls: FeatureFlags): Record<PlanFeatureKey, boolean> {
  const out = {} as Record<PlanFeatureKey, boolean>;
  for (const { key, field } of FEATURE_FLAGS) out[key] = controls[field] !== false;
  return out;
}

/** Turn the public feature map back into org control fields. */
export function flagFields(features: Record<PlanFeatureKey, boolean>): FeatureFlags {
  const out = {} as FeatureFlags;
  for (const { key, field } of FEATURE_FLAGS) out[field] = features[key] !== false;
  return out;
}

type SpecialtyContent = {
  glass?: unknown;
  physio?: unknown[];
  diet?: unknown[];
  specialty?: Record<string, unknown>;
  cc?: { teeth?: unknown[] }[];
  oe?: { findings?: { teeth?: unknown[] }[] };
  dx?: { teeth?: unknown[] }[];
  plan?: { teeth?: unknown[] }[];
};

function hasTeeth(content: SpecialtyContent): boolean {
  return [content.cc, content.oe?.findings, content.dx, content.plan].some((rows) => rows?.some((row) => row.teeth?.length));
}

/** The first locked specialty section that still has writing. */
export function lockedSpecialtySection(content: SpecialtyContent | null | undefined, controls: FeatureFlags): string {
  if (!content) return "";
  if (!featureOn(controls, "eyeGlass") && content.specialty?.["eye-glass"]) return "Eye glass";
  if (!featureOn(controls, "dentalChart") && (content.specialty?.["dental-chart"] || hasTeeth(content))) return "Dental chart";
  if (!featureOn(controls, "dietChart") && (content.diet?.length || content.specialty?.["diet-goals"])) return "Diet chart";
  if (!featureOn(controls, "physiotherapy") && content.physio?.length) return "Physiotherapy";
  return "";
}
