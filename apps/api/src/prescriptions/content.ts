/**
 * Prescription content, schema v2 (FEATURE_PLAN §11.2), on the server (F-02).
 *
 * The same types as apps/web-doctor/src/editor/content.ts (there is no shared
 * package yet, so keep the two in step). Two jobs here:
 *
 * - `parseContentV2(raw)` checks the shape and returns a clean copy: unknown
 *   keys dropped, strings trimmed and capped, lists capped, items without a
 *   label dropped, enums defaulted. What a client sends is never stored as is.
 * - `toLegacy(content)` fills the legacy text fields and medication lines
 *   (chief complaint, diagnosis, advice, follow-up date) from the content.
 *   The doctor app sends its own, pad-formatted copy of these, which wins;
 *   this is the fallback for a client that sends only `content`.
 */

export type DurationUnit = "d" | "w" | "m" | "y";
export type Dur = { value: number; unit: DurationUnit };
export type HxSubType = "medical" | "investigation" | "drug" | "surgical" | "family" | "personal" | "other";
export type VitalKey = "height" | "weight" | "bmi" | "bp" | "pulse" | "temp" | "spo2" | "rr" | "rbs";
export type DoseSource = "brand" | "generic" | "standard" | "group" | "manual";

export type CcItem = { termId?: string; label: string; duration?: Dur; side?: "L" | "R" | "B"; note?: string };
export type HxItem = { termId?: string; subType: HxSubType; label: string; fields: Record<string, string>; note?: string };
export type OeFinding = { termId?: string; label: string; value?: string; note?: string };
export type OeContent = { vitals: Partial<Record<VitalKey, string>>; findings: OeFinding[] };
export type InvItem = {
  termId?: string;
  label: string;
  mode: "advised" | "report";
  date?: string;
  value?: string;
  unit?: string;
  ref?: [number, number];
  flag?: "H" | "L" | "N";
  note?: string;
};
export type DxItem = { termId?: string; label: string; code?: string; status: "provisional" | "confirmed"; note?: string };
export type RxLine = {
  medicineId?: string;
  brand: string;
  generic: string;
  form: string;
  strength: string;
  dose: string;
  unit: string;
  timing: string;
  duration: string;
  note?: string;
  doseSource: DoseSource;
  confirmed: boolean;
  allergyOverride?: string;
};
export type PlanItem = { termId?: string; label: string; note?: string };
export type AdvItem = { termId?: string; label: string; labelBn?: string; note?: string };
export type FuContent = { date?: string; days?: number; texts: string[] };
export type CustomItem = { label: string; note?: string };
export type SpecialtySheet = Record<string, string>;

export type RxContentV2 = {
  schemaVersion: 2;
  cc: CcItem[];
  hx: HxItem[];
  oe: OeContent;
  inv: InvItem[];
  dx: DxItem[];
  rx: RxLine[];
  plan: PlanItem[];
  adv: AdvItem[];
  fu: FuContent | null;
  groupsApplied: string[];
  custom?: Record<string, CustomItem[]>;
  specialty?: Record<string, SpecialtySheet>;
};

export class ContentError extends Error {}

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

const MAX_TEXT = 500;
const MAX_NOTE = 1000;
const MAX_ITEMS = 100;
const MAX_KEYS = 40;

const HX_SUBTYPES: HxSubType[] = ["medical", "investigation", "drug", "surgical", "family", "personal", "other"];
const VITALS: VitalKey[] = ["height", "weight", "bmi", "bp", "pulse", "temp", "spo2", "rr", "rbs"];
const DOSE_SOURCES: DoseSource[] = ["brand", "generic", "standard", "group", "manual"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// Small readers: each returns a clean value or undefined
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined);
const list = (v: unknown, max = MAX_ITEMS): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);

function str(v: unknown, max = MAX_TEXT): string | undefined {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const s = String(v).trim().slice(0, max);
  return s || undefined;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

function num(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** Copies only the keys that are set, so stored JSON has no `undefined` noise. */
function compact<T extends Obj>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

function strMap(v: unknown, maxLen = MAX_TEXT): Record<string, string> {
  const out: Record<string, string> = {};
  const o = obj(v);
  if (!o) return out;
  for (const [k, raw] of Object.entries(o).slice(0, MAX_KEYS)) {
    const key = str(k, 60);
    const val = str(raw, maxLen);
    if (key && val) out[key] = val;
  }
  return out;
}

const labelled = <T extends { label: string }>(items: (T | null)[]): T[] => items.filter((x): x is T => !!x && !!x.label);

// ---------------------------------------------------------------------------
// parseContentV2
// ---------------------------------------------------------------------------

/** A clean copy of prescription content, or a ContentError for the wrong shape. */
export function parseContentV2(raw: unknown): RxContentV2 {
  const c = obj(raw);
  if (!c) throw new ContentError("content must be an object");
  if (c.schemaVersion !== 2) throw new ContentError(`content.schemaVersion must be 2 (got ${JSON.stringify(c.schemaVersion)})`);

  const cc = labelled(
    list(c.cc).map((v) => {
      const o = obj(v);
      if (!o) return null;
      const d = obj(o.duration);
      const value = num(d?.value);
      const unit = oneOf(d?.unit, ["d", "w", "m", "y"] as const);
      return compact({
        termId: str(o.termId, 80),
        label: str(o.label) ?? "",
        duration: value != null && value > 0 && unit ? { value, unit } : undefined,
        side: oneOf(o.side, ["L", "R", "B"] as const),
        note: str(o.note, MAX_NOTE),
      } as CcItem);
    }),
  );

  const hx = labelled(
    list(c.hx).map((v) => {
      const o = obj(v);
      if (!o) return null;
      return compact({
        termId: str(o.termId, 80),
        subType: oneOf(o.subType, HX_SUBTYPES) ?? "other",
        label: str(o.label) ?? "",
        fields: strMap(o.fields),
        note: str(o.note, MAX_NOTE),
      } as HxItem);
    }),
  );

  const oeRaw = obj(c.oe) ?? {};
  const vitals: Partial<Record<VitalKey, string>> = {};
  const vr = obj(oeRaw.vitals) ?? {};
  for (const k of VITALS) {
    const v = str(vr[k], 40);
    if (v) vitals[k] = v;
  }
  const findings = labelled(
    list(oeRaw.findings).map((v) => {
      const o = obj(v);
      if (!o) return null;
      return compact({ termId: str(o.termId, 80), label: str(o.label) ?? "", value: str(o.value), note: str(o.note, MAX_NOTE) } as OeFinding);
    }),
  );

  const inv = labelled(
    list(c.inv).map((v) => {
      const o = obj(v);
      if (!o) return null;
      const r = Array.isArray(o.ref) ? o.ref.map(num) : [];
      const date = str(o.date, 10);
      return compact({
        termId: str(o.termId, 80),
        label: str(o.label) ?? "",
        mode: oneOf(o.mode, ["advised", "report"] as const) ?? "advised",
        date: date && ISO_DATE.test(date) ? date : undefined,
        value: str(o.value, 120),
        unit: str(o.unit, 40),
        ref: r.length === 2 && r[0] != null && r[1] != null ? ([r[0], r[1]] as [number, number]) : undefined,
        flag: oneOf(o.flag, ["H", "L", "N"] as const),
        note: str(o.note, MAX_NOTE),
      } as InvItem);
    }),
  );

  const dx = labelled(
    list(c.dx).map((v) => {
      const o = obj(v);
      if (!o) return null;
      return compact({
        termId: str(o.termId, 80),
        label: str(o.label) ?? "",
        code: str(o.code, 20),
        status: oneOf(o.status, ["provisional", "confirmed"] as const) ?? "confirmed",
        note: str(o.note, MAX_NOTE),
      } as DxItem);
    }),
  );

  const rx = list(c.rx)
    .map((v) => {
      const o = obj(v);
      if (!o) return null;
      const brand = str(o.brand);
      if (!brand) return null;
      return compact({
        medicineId: str(o.medicineId, 80),
        brand,
        generic: str(o.generic) ?? "",
        form: str(o.form, 40) ?? "",
        strength: str(o.strength, 120) ?? "",
        dose: str(o.dose, 120) ?? "",
        unit: str(o.unit, 40) ?? "",
        timing: str(o.timing, 120) ?? "",
        duration: str(o.duration, 120) ?? "",
        note: str(o.note, MAX_NOTE),
        doseSource: oneOf(o.doseSource, DOSE_SOURCES) ?? "manual",
        confirmed: o.confirmed === true,
        allergyOverride: str(o.allergyOverride, MAX_NOTE),
      } as RxLine);
    })
    .filter((x): x is RxLine => !!x);

  const simple = (v: unknown): PlanItem | null => {
    const o = obj(v);
    return o ? compact({ termId: str(o.termId, 80), label: str(o.label) ?? "", note: str(o.note, MAX_NOTE) } as PlanItem) : null;
  };
  const plan = labelled(list(c.plan).map(simple));
  const adv = labelled(
    list(c.adv).map((v) => {
      const o = obj(v);
      if (!o) return null;
      return compact({ termId: str(o.termId, 80), label: str(o.label) ?? "", labelBn: str(o.labelBn), note: str(o.note, MAX_NOTE) } as AdvItem);
    }),
  );

  let fu: FuContent | null = null;
  const f = obj(c.fu);
  if (f) {
    const date = str(f.date, 10);
    const days = num(f.days);
    const texts = list(f.texts, 20).map((t) => str(t)).filter((t): t is string => !!t);
    const next = compact({
      date: date && ISO_DATE.test(date) ? date : undefined,
      days: days != null && days >= 1 && days <= 3650 ? Math.round(days) : undefined,
      texts,
    } as FuContent);
    if (next.date || next.days || next.texts.length) fu = next;
  }

  const out: RxContentV2 = {
    schemaVersion: 2,
    cc,
    hx,
    oe: { vitals, findings },
    inv,
    dx,
    rx,
    plan,
    adv,
    fu,
    groupsApplied: list(c.groupsApplied, 50).map((g) => str(g, 80)).filter((g): g is string => !!g),
  };

  const custom: Record<string, CustomItem[]> = {};
  for (const [id, items] of Object.entries(obj(c.custom) ?? {}).slice(0, MAX_KEYS)) {
    const key = str(id, 60);
    const clean = labelled(list(items).map((v) => {
      const o = obj(v);
      return o ? compact({ label: str(o.label) ?? "", note: str(o.note, MAX_NOTE) } as CustomItem) : null;
    }));
    if (key && clean.length) custom[key] = clean;
  }
  if (Object.keys(custom).length) out.custom = custom;

  const specialty: Record<string, SpecialtySheet> = {};
  for (const [id, sheet] of Object.entries(obj(c.specialty) ?? {}).slice(0, MAX_KEYS)) {
    const key = str(id, 60);
    const clean = strMap(sheet);
    if (key && Object.keys(clean).length) specialty[key] = clean;
  }
  if (Object.keys(specialty).length) out.specialty = specialty;

  return out;
}

// ---------------------------------------------------------------------------
// toLegacy
// ---------------------------------------------------------------------------

export type LegacyLine = {
  medicineId?: string;
  brand: string;
  generic?: string;
  strength?: string;
  dose?: string;
  frequency?: string;
  duration?: string;
  instructions?: string;
  instructionsBn?: string;
};

export type LegacyFields = {
  chiefComplaint: string;
  diagnosis: string;
  advice: string;
  adviceBn: string;
  followUpDate: string;
  lines: LegacyLine[];
};

const UNIT_WORD: Record<DurationUnit, string> = { d: "day", w: "week", m: "month", y: "year" };
const SIDE_WORD = { L: "left", R: "right", B: "both sides" } as const;

const withNote = (text: string, note?: string) => (note ? `${text} (${note})` : text);

/** "2026-12-16" + 7 → "2026-12-23" (UTC dates, no time zone shifts). */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Plain-text legacy fields from content. `today` is yyyy-mm-dd, for a follow-up given in days. */
export function toLegacy(c: RxContentV2, today: string): LegacyFields {
  const cc = c.cc.map((i) => {
    const bits = [i.label];
    if (i.duration) bits.push(`for ${i.duration.value} ${UNIT_WORD[i.duration.unit]}${i.duration.value === 1 ? "" : "s"}`);
    if (i.side) bits.push(`(${SIDE_WORD[i.side]})`);
    return withNote(bits.join(" "), i.note);
  });
  const dx = c.dx.map((d) => withNote(`${d.label}${d.code ? ` [${d.code}]` : ""}${d.status === "provisional" ? " (provisional)" : ""}`, d.note));
  const plan = c.plan.map((p) => withNote(p.label, p.note));
  const fuTexts = c.fu?.texts ?? [];
  const followUpDate = c.fu?.date ?? (c.fu?.days ? addDays(today, c.fu.days) : "");
  return {
    chiefComplaint: cc.join("\n"),
    diagnosis: dx.join("\n"),
    advice: [...plan, ...c.adv.map((a) => withNote(a.label, a.note))].join("\n"),
    adviceBn: [...plan, ...c.adv.map((a) => withNote(a.labelBn || a.label, a.note)), ...fuTexts].join("\n"),
    followUpDate,
    lines: c.rx.map((l) =>
      compact({
        medicineId: l.medicineId,
        brand: [l.form, l.brand].filter(Boolean).join(" "),
        generic: l.generic || undefined,
        strength: l.strength || undefined,
        dose: [l.dose, l.unit].filter(Boolean).join(" ") || undefined,
        frequency: l.timing || undefined,
        duration: l.duration || undefined,
        instructions: l.note,
        instructionsBn: l.note,
      } as LegacyLine),
    ),
  };
}
