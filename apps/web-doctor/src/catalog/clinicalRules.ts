/** Pure helpers for the admin's clinical settings and term details. No network or storage. */

export type ClinicalVital = { key: string; label: string; unit: string; placeholder: string; enabled: boolean };
export type ClinicalSettings = { followUpDays: number[]; vitals: ClinicalVital[] };

export function normalizeSettings(raw: unknown): ClinicalSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ClinicalSettings>;
  const days = Array.isArray(r.followUpDays)
    ? [...new Set(r.followUpDays.map((n) => Math.floor(Number(n))).filter((n) => n >= 1 && n <= 365))].sort((a, b) => a - b)
    : [];
  const vitals = Array.isArray(r.vitals)
    ? r.vitals
        .filter((v) => v && String(v.key || "").trim() && String(v.label || "").trim())
        .map((v) => ({
          key: String(v.key).trim().toLowerCase(),
          label: String(v.label).trim(),
          unit: String(v.unit ?? ""),
          placeholder: String(v.placeholder ?? ""),
          enabled: v.enabled !== false,
        }))
    : [];
  return { followUpDays: days, vitals };
}

type GridVital = { key: string; label: string; unit: string; computed?: boolean };

/**
 * The vitals grid in the admin's order. Units stay the built-in ones, because
 * the flags and calculators read values in them. A hidden vital that already
 * has a value stays, so nothing recorded is out of sight.
 */
export function gridVitals<T extends GridVital>(builtIn: readonly T[], admin: readonly ClinicalVital[], values: Partial<Record<string, string>> = {}): (T & { placeholder?: string })[] {
  const byKey = new Map(builtIn.filter((v) => !v.computed).map((v) => [v.key, v]));
  const seen = new Set<string>();
  const out: (T & { placeholder?: string })[] = [];
  for (const v of admin) {
    const base = byKey.get(v.key);
    if (!base || seen.has(v.key)) continue;
    seen.add(v.key);
    if (v.enabled || values[v.key]) out.push({ ...base, label: v.label || base.label, placeholder: v.placeholder });
  }
  if (!out.length) return [...builtIn];
  for (const [key, base] of byKey) if (!seen.has(key) && values[key]) out.push(base);
  const bmi = builtIn.find((v) => v.computed);
  const at = Math.max(out.findIndex((v) => v.key === "height"), out.findIndex((v) => v.key === "weight"));
  if (bmi && at >= 0) out.splice(at + 1, 0, bmi);
  return out;
}

// --- Term details -------------------------------------------------------------

export type TermDetails = { synonyms: string[]; valueOptions: string[]; unit: string; ref: [number, number] | null; sided: boolean };

const strings = (v: unknown) => (Array.isArray(v) ? v.map((s) => String(s ?? "").trim()).filter(Boolean) : []);

/** What the admin wrote on a preset term (Clinical presets → Terms → Edit). */
export function termDetails(meta: unknown): TermDetails {
  const m = (meta && typeof meta === "object" ? meta : {}) as Record<string, unknown>;
  const lo = String(m.refLow ?? "").trim();
  const hi = String(m.refHigh ?? "").trim();
  const [a, b] = [Number(lo), Number(hi)];
  return {
    synonyms: strings(m.synonyms),
    valueOptions: strings(m.valueOptions),
    unit: String(m.unit ?? "").trim(),
    ref: lo && hi && Number.isFinite(a) && Number.isFinite(b) && a <= b ? [a, b] : null,
    sided: m.sided === true,
  };
}
