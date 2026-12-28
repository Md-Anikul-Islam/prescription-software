/**
 * Checks a doctor item sent by the editor (pure: no database). See the
 * DoctorItem model for what each kind holds.
 */

import { ContentError } from "../prescriptions/content";

export const ITEM_KINDS = ["term", "note", "dose", "med", "prefs"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const MAX_ITEMS_PER_DOCTOR = 20_000;
const MAX_KEY = 300;
const MAX_DATA_BYTES: Record<ItemKind, number> = { term: 2_000, note: 2_000, dose: 6_000, med: 2_000, prefs: 20_000 };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined);

function str(v: unknown, max: number): string | undefined {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const s = String(v).trim().slice(0, max);
  return s || undefined;
}

function compact(o: Obj): Obj {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

const MAX_RECENT_DOSES = 5;

/** The last few doses kept next to the usual one, newest first. */
function recentDoses(v: unknown): Obj[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v
    .map((r) => obj(r) ?? {})
    .map((r) => compact({ dose: str(r.dose, 120), unit: str(r.unit, 40), timing: str(r.timing, 120), duration: str(r.duration, 120) }))
    .filter((r) => r.dose)
    .slice(0, MAX_RECENT_DOSES);
}

export function cleanKind(v: unknown): ItemKind {
  if (typeof v !== "string" || !(ITEM_KINDS as readonly string[]).includes(v)) throw new ContentError(`kind must be one of ${ITEM_KINDS.join(", ")}`);
  return v as ItemKind;
}

export function cleanKey(kind: ItemKind, v: unknown): string {
  const key = typeof v === "string" ? v.trim().slice(0, MAX_KEY) : "";
  if (!key) throw new ContentError("key is required");
  if (kind === "term" && !/^[a-z.]+\|.+/.test(key)) throw new ContentError('a term key is "<section>|<label>"');
  if (kind === "note" && !/^[a-z.]+\|.+\|[a-z0-9]+$/.test(key)) throw new ContentError('a note key is "<section>|<item>|<hash>"');
  if (kind === "dose" && !/^[bg]:.+/.test(key)) throw new ContentError('a dose key starts with "b:" (brand) or "g:" (generic)');
  if (kind === "prefs" && key !== "editor") throw new ContentError('the prefs key is "editor"');
  return key;
}

/** Only the fields each kind keeps. */
export function cleanData(kind: ItemKind, v: unknown): Obj {
  const o = obj(v) ?? {};
  let out: Obj;
  switch (kind) {
    case "term":
      out = compact({ label: str(o.label, 500), labelBn: str(o.labelBn, 500), hint: str(o.hint, 60), termId: str(o.termId, 80) });
      if (!out.label) throw new ContentError("a term needs a label");
      break;
    case "note":
      out = compact({ label: str(o.label, 500), item: str(o.item, 500) });
      if (!out.label) throw new ContentError("a note needs text");
      break;
    case "dose":
      out = compact({
        dose: str(o.dose, 120),
        unit: str(o.unit, 40),
        timing: str(o.timing, 120),
        duration: str(o.duration, 120),
        note: str(o.note, 500),
        recent: recentDoses(o.recent),
      });
      // No dose but a recent list: the doctor removed their default.
      if (!out.dose && !out.recent) throw new ContentError("a dose needs a dose");
      break;
    case "med":
      out = compact({ id: str(o.id, 80), brand: str(o.brand, 200), generic: str(o.generic, 300), strength: str(o.strength, 120), form: str(o.form, 40), pos: cleanCount(o.pos) });
      if (!out.brand) throw new ContentError("a medicine needs a brand");
      break;
    case "prefs":
      out = o;
      break;
  }
  if (JSON.stringify(out).length > MAX_DATA_BYTES[kind]) throw new ContentError(`This ${kind} is too large`);
  return out;
}

export function cleanCount(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 1_000_000) : undefined;
}
