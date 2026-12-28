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
export type HxSubType = "medical" | "surgical" | "drug" | "allergy" | "family" | "personal" | "investigation" | "other";
export type VitalKey = "height" | "weight" | "bmi" | "bp" | "pulse" | "temp" | "spo2" | "rr" | "rbs";
export type DoseSource = "brand" | "generic" | "standard" | "group" | "manual";

export type Side = "L" | "R" | "B";
/** Selected teeth, quadrant plus number: ["UR6", "LLC"]. */
export type Teeth = string[];

/** Marker colours (#rrggbb) on an item's name and on its note, each on its own. */
export type Highlight = { name?: string; note?: string };
type Marked = { hl?: Highlight };

export type CcItem = { termId?: string; label: string; duration?: Dur; side?: Side; teeth?: Teeth; note?: string } & Marked;
export type HxItem = { termId?: string; subType: HxSubType; label: string; fields: Record<string, string>; note?: string } & Marked;
export type OeFinding = { termId?: string; label: string; value?: string; teeth?: Teeth; note?: string } & Marked;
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
  side?: Side;
  teeth?: Teeth;
  note?: string;
} & Marked;
export type DxItem = { termId?: string; label: string; code?: string; status: "provisional" | "confirmed"; side?: Side; teeth?: Teeth; note?: string } & Marked;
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
  /** Other brands allowed instead, printed "Napa / Ace". */
  alternates?: RxMed[];
  /** Later dose steps, printed under the first: "এরপর ১+০+১ টি, ৭ দিন". */
  steps?: RxStep[];
} & Marked;
export type RxMed = { medicineId?: string; brand: string; generic: string; form: string; strength: string };
export type RxStep = { joiner: string; med?: RxMed; dose: string; unit: string; timing: string; duration: string; note?: string };
export type PlanItem = {
  termId?: string;
  label: string;
  kind?: "physio";
  duration?: Dur;
  date?: string;
  teeth?: Teeth;
  note?: string;
  nextPlan?: string;
  nextDate?: string;
} & Marked;
export type PhysioItem = { termId?: string; label: string; region?: string; side?: Side; dose?: string; frequency?: string; duration?: Dur; note?: string } & Marked;
/** A food in its meal; `meal` is a key of `MEALS`. */
export type DietItem = { termId?: string; label: string; labelBn?: string; meal: string; time?: string; amount?: string; unit?: string; note?: string } & Marked;
export type AdvItem = { termId?: string; label: string; labelBn?: string; note?: string } & Marked;
export type FuContent = { date?: string; days?: number; texts: string[] };
export type CustomItem = { label: string; note?: string } & Marked;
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
  physio: PhysioItem[];
  diet: DietItem[];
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
/** Fields of one specialty form (oncology treatment: four therapies of up to five medicines, chemotherapy with its worked-out doses; examination pictures: 35 with a note and six marks each). */
const MAX_SHEET_KEYS = 300;

const HX_SUBTYPES: HxSubType[] = ["medical", "surgical", "drug", "allergy", "family", "personal", "investigation", "other"];
const VITALS: VitalKey[] = ["height", "weight", "bmi", "bp", "pulse", "temp", "spo2", "rr", "rbs"];
const DOSE_SOURCES: DoseSource[] = ["brand", "generic", "standard", "group", "manual"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SIDES = ["L", "R", "B"] as const;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Meals of the diet chart, in the order of the day (the doctor app's sections/dietChart/model.ts). */
const MEALS: Record<string, string> = { early: "Early morning", breakfast: "Breakfast", midmorning: "Mid-morning", lunch: "Lunch", afternoon: "Afternoon", dinner: "Dinner", bedtime: "Bedtime" };
const TOOTH = /^(?:UR|UL|LR|LL)[1-8A-E]$/;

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

function strMap(v: unknown, maxLen = MAX_TEXT, maxKeys = MAX_KEYS): Record<string, string> {
  const out: Record<string, string> = {};
  const o = obj(v);
  if (!o) return out;
  for (const [k, raw] of Object.entries(o).slice(0, maxKeys)) {
    const key = str(k, 60);
    const val = str(raw, maxLen);
    if (key && val) out[key] = val;
  }
  return out;
}

function isoDate(v: unknown): string | undefined {
  const s = str(v, 10);
  return s && ISO_DATE.test(s) ? s : undefined;
}

function dur(v: unknown): Dur | undefined {
  const o = obj(v);
  const value = num(o?.value);
  const unit = oneOf(o?.unit, ["d", "w", "m", "y"] as const);
  return value != null && value > 0 && unit ? { value, unit } : undefined;
}

function teeth(v: unknown): Teeth | undefined {
  const out = [...new Set(list(v, 60).filter((t): t is string => typeof t === "string" && TOOTH.test(t)))];
  return out.length ? out : undefined;
}

const MAX_ALTERNATES = 6;
const MAX_STEPS = 8;
const DEFAULT_JOINER = "এরপর";

function rxMed(v: unknown): RxMed | undefined {
  const o = obj(v);
  const brand = str(o?.brand);
  if (!o || !brand) return undefined;
  return compact({
    medicineId: str(o.medicineId, 80),
    brand,
    generic: str(o.generic) ?? "",
    form: str(o.form, 40) ?? "",
    strength: str(o.strength, 120) ?? "",
  } as RxMed);
}

function rxSteps(v: unknown): RxStep[] | undefined {
  const out = list(v, MAX_STEPS)
    .map((x): RxStep | null => {
      const o = obj(x);
      if (!o) return null;
      return compact({
        joiner: typeof o.joiner === "string" ? o.joiner.trim().slice(0, 60) : DEFAULT_JOINER,
        med: rxMed(o.med),
        dose: str(o.dose, 120) ?? "",
        unit: str(o.unit, 40) ?? "",
        timing: str(o.timing, 120) ?? "",
        duration: str(o.duration, 120) ?? "",
        note: str(o.note, MAX_NOTE),
      } as RxStep);
    })
    .filter((x): x is RxStep => !!x);
  return out.length ? out : undefined;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** The item's marker colours: `...hl(o)`. */
function hl(o: Obj): Marked {
  const h = obj(o.hl);
  const color = (v: unknown) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : undefined);
  const out = compact({ name: color(h?.name), note: color(h?.note) });
  return out.name || out.note ? { hl: out } : {};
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
      return compact({
        termId: str(o.termId, 80),
        label: str(o.label) ?? "",
        duration: dur(o.duration),
        side: oneOf(o.side, SIDES),
        teeth: teeth(o.teeth),
        note: str(o.note, MAX_NOTE),
        ...hl(o),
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
        ...hl(o),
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
      return compact({ termId: str(o.termId, 80), label: str(o.label) ?? "", value: str(o.value), teeth: teeth(o.teeth), note: str(o.note, MAX_NOTE), ...hl(o) } as OeFinding);
    }),
  );

  const inv = labelled(
    list(c.inv).map((v) => {
      const o = obj(v);
      if (!o) return null;
      const r = Array.isArray(o.ref) ? o.ref.map(num) : [];
      return compact({
        termId: str(o.termId, 80),
        label: str(o.label) ?? "",
        mode: oneOf(o.mode, ["advised", "report"] as const) ?? "advised",
        date: isoDate(o.date),
        value: str(o.value, 120),
        unit: str(o.unit, 40),
        ref: r.length === 2 && r[0] != null && r[1] != null ? ([r[0], r[1]] as [number, number]) : undefined,
        flag: oneOf(o.flag, ["H", "L", "N"] as const),
        side: oneOf(o.side, SIDES),
        teeth: teeth(o.teeth),
        note: str(o.note, MAX_NOTE),
        ...hl(o),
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
        side: oneOf(o.side, SIDES),
        teeth: teeth(o.teeth),
        note: str(o.note, MAX_NOTE),
        ...hl(o),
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
        alternates: (() => {
          const alts = list(o.alternates, MAX_ALTERNATES).map(rxMed).filter((m): m is RxMed => !!m);
          return alts.length ? alts : undefined;
        })(),
        steps: rxSteps(o.steps),
        ...hl(o),
      } as RxLine);
    })
    .filter((x): x is RxLine => !!x);

  const plan = labelled(
    list(c.plan).map((v) => {
      const o = obj(v);
      if (!o) return null;
      return compact({
        termId: str(o.termId, 80),
        label: str(o.label) ?? "",
        kind: oneOf(o.kind, ["physio"] as const),
        duration: dur(o.duration),
        date: isoDate(o.date),
        teeth: teeth(o.teeth),
        note: str(o.note, MAX_NOTE),
        nextPlan: str(o.nextPlan, MAX_NOTE),
        nextDate: isoDate(o.nextDate),
        ...hl(o),
      } as PlanItem);
    }),
  );
  const physio = labelled(
    list(c.physio).map((v) => {
      const o = obj(v);
      if (!o) return null;
      return compact({
        termId: str(o.termId, 80),
        label: str(o.label) ?? "",
        region: str(o.region, 120),
        side: oneOf(o.side, SIDES),
        dose: str(o.dose, 120),
        frequency: str(o.frequency, 120),
        duration: dur(o.duration),
        note: str(o.note, MAX_NOTE),
        ...hl(o),
      } as PhysioItem);
    }),
  );
  const diet = labelled(
    list(c.diet).map((v) => {
      const o = obj(v);
      if (!o) return null;
      const time = str(o.time, 5);
      return compact({
        termId: str(o.termId, 80),
        label: str(o.label) ?? "",
        labelBn: str(o.labelBn),
        meal: oneOf(o.meal, Object.keys(MEALS)) ?? "breakfast",
        time: time && CLOCK.test(time) ? time : undefined,
        amount: str(o.amount, 40),
        unit: str(o.unit, 40),
        note: str(o.note, MAX_NOTE),
        ...hl(o),
      } as DietItem);
    }),
  );
  const adv = labelled(
    list(c.adv).map((v) => {
      const o = obj(v);
      if (!o) return null;
      return compact({ termId: str(o.termId, 80), label: str(o.label) ?? "", labelBn: str(o.labelBn), note: str(o.note, MAX_NOTE), ...hl(o) } as AdvItem);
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
    physio,
    diet,
    adv,
    fu,
    groupsApplied: list(c.groupsApplied, 50).map((g) => str(g, 80)).filter((g): g is string => !!g),
  };

  const custom: Record<string, CustomItem[]> = {};
  for (const [id, items] of Object.entries(obj(c.custom) ?? {}).slice(0, MAX_KEYS)) {
    const key = str(id, 60);
    const clean = labelled(list(items).map((v) => {
      const o = obj(v);
      return o ? compact({ label: str(o.label) ?? "", note: str(o.note, MAX_NOTE), ...hl(o) } as CustomItem) : null;
    }));
    if (key && clean.length) custom[key] = clean;
  }
  if (Object.keys(custom).length) out.custom = custom;

  const specialty: Record<string, SpecialtySheet> = {};
  for (const [id, sheet] of Object.entries(obj(c.specialty) ?? {}).slice(0, MAX_KEYS)) {
    const key = str(id, 60);
    const clean = strMap(sheet, MAX_TEXT, MAX_SHEET_KEYS);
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

const durWords = (d: Dur) => `${d.value} ${UNIT_WORD[d.unit]}${d.value === 1 ? "" : "s"}`;
/** The label with its side and teeth: "Knee pain (left)", "Caries (UR6 LL7)". */
const placed = (i: { label: string; side?: Side; teeth?: Teeth }) =>
  [i.label, i.side && `(${SIDE_WORD[i.side]})`, i.teeth?.length && `(${i.teeth.join(" ")})`].filter(Boolean).join(" ");
const dmy = (iso: string) => iso.split("-").reverse().join("/");

const withNote = (text: string, note?: string) => (note ? `${text} (${note})` : text);

/** "2026-12-16" + 7 → "2026-12-23" (UTC dates, no time zone shifts). */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The line's note followed by its later dose steps, as plain text. Each joiner
 * closes the part before it, as on the pad: "if fever; এরপর, tab Ace: 1+0+1 tablet, 7d".
 */
function withSteps(l: RxLine): string | undefined {
  const steps = (l.steps ?? []).filter((st) => st.dose || st.duration || st.med);
  const join = (j?: string) => (j?.trim() ? `${j.trim()},` : "");
  const parts = steps.map((st, k) => {
    const med = st.med ? `${[st.med.form, st.med.brand, st.med.strength].filter(Boolean).join(" ")}: ` : "";
    const sig = [[st.dose, st.unit].filter(Boolean).join(" "), st.timing, st.duration, st.note].filter(Boolean).join(", ");
    return [`${med}${sig}`, join(steps[k + 1]?.joiner)].filter(Boolean).join(", ");
  });
  const text = parts.length ? [join(steps[0].joiner), ...parts].filter(Boolean).join(" ") : "";
  return [l.note, text].filter(Boolean).join("; ") || undefined;
}

/** Plain-text legacy fields from content. `today` is yyyy-mm-dd, for a follow-up given in days. */
export function toLegacy(c: RxContentV2, today: string): LegacyFields {
  const cc = c.cc.map((i) => {
    const bits = [i.label];
    if (i.duration) bits.push(`for ${durWords(i.duration)}`);
    if (i.side) bits.push(`(${SIDE_WORD[i.side]})`);
    if (i.teeth?.length) bits.push(`(${i.teeth.join(" ")})`);
    return withNote(bits.join(" "), i.note);
  });
  const dx = c.dx.map((d) => withNote(`${placed(d)}${d.code ? ` [${d.code}]` : ""}${d.status === "provisional" ? " (provisional)" : ""}`, d.note));
  const plan = c.plan.map((p) => {
    const text = [placed(p), p.duration && durWords(p.duration), p.date && dmy(p.date)].filter(Boolean).join(", ");
    const next = [p.nextPlan, p.nextDate && dmy(p.nextDate)].filter(Boolean).join(", ");
    return withNote(text, [p.note, next && `Next: ${next}`].filter(Boolean).join("; "));
  });
  const physio = c.physio.map((p) => {
    const how = [[p.region, p.side && `(${SIDE_WORD[p.side]})`].filter(Boolean).join(" "), p.dose, p.frequency, p.duration && durWords(p.duration)].filter(Boolean).join(", ");
    return withNote(`Physiotherapy: ${p.label}${how ? `: ${how}` : ""}`, p.note);
  });
  // One line a meal: "Breakfast (08:00): Ruti 2 piece; Boiled egg 1 piece".
  const diet = (bn: boolean) =>
    Object.entries(MEALS).flatMap(([key, name]) => {
      const foods = c.diet.filter((d) => d.meal === key);
      if (!foods.length) return [];
      const time = foods.find((d) => d.time)?.time;
      return [`${name}${time ? ` (${time})` : ""}: ${foods.map((d) => withNote([(bn && d.labelBn) || d.label, d.amount, d.unit].filter(Boolean).join(" "), d.note)).join("; ")}`];
    });
  const fuTexts = c.fu?.texts ?? [];
  const followUpDate = c.fu?.date ?? (c.fu?.days ? addDays(today, c.fu.days) : "");
  return {
    chiefComplaint: cc.join("\n"),
    diagnosis: dx.join("\n"),
    advice: [...physio, ...diet(false), ...plan, ...c.adv.map((a) => withNote(a.label, a.note))].join("\n"),
    adviceBn: [...physio, ...diet(true), ...plan, ...c.adv.map((a) => withNote(a.labelBn || a.label, a.note)), ...fuTexts].join("\n"),
    followUpDate,
    lines: c.rx.map((l) =>
      compact({
        medicineId: l.medicineId,
        brand: [
          [l.form, l.brand].filter(Boolean).join(" "),
          ...(l.alternates ?? []).map((m) => [m.form, m.brand, m.strength].filter(Boolean).join(" ")),
        ].join(" / "),
        generic: l.generic || undefined,
        strength: l.strength || undefined,
        dose: [l.dose, l.unit].filter(Boolean).join(" ") || undefined,
        frequency: l.timing || undefined,
        duration: l.duration || undefined,
        instructions: withSteps(l),
        instructionsBn: withSteps(l),
      } as LegacyLine),
    ),
  };
}
