/**
 * Checks a doctor group or template sent by the editor (pure: no database).
 *
 * A group is a partial prescription: `content` holds only the sections it
 * fills. A section group (section = cc … fu) fills that section, except a
 * medicine group, which may also carry advice and a follow-up. A template
 * (section = "all") may fill any section.
 */

import { ContentError, parseContentV2, type RxContentV2 } from "../prescriptions/content";

export const GROUP_SECTIONS = ["cc", "hx", "oe", "inv", "dx", "rx", "physio", "diet", "plan", "adv", "fu", "all"] as const;
export type GroupSection = (typeof GROUP_SECTIONS)[number];

/** Content keys a group of each section may fill. */
const FILLS: Record<Exclude<GroupSection, "all">, (keyof RxContentV2)[]> = {
  cc: ["cc"],
  hx: ["hx"],
  oe: ["oe"],
  inv: ["inv"],
  dx: ["dx"],
  rx: ["rx", "adv", "fu"],
  physio: ["physio"],
  diet: ["diet"],
  plan: ["plan"],
  adv: ["adv"],
  fu: ["fu"],
};

/** Content keys a template keeps: none of this visit's vitals, dates or applied-group list. */
const TEMPLATE_KEYS: (keyof RxContentV2)[] = ["cc", "hx", "oe", "inv", "dx", "rx", "physio", "diet", "plan", "adv", "fu", "custom", "specialty"];

export const MAX_NAME = 120;
export const MAX_CONTENT_BYTES = 200_000;
export const MAX_GROUPS_PER_DOCTOR = 2000;

export type GroupContent = Partial<Omit<RxContentV2, "schemaVersion" | "groupsApplied">>;

export type CleanGroup = { id: string; section: GroupSection; name: string; content: GroupContent; clientUpdatedAt: Date };

/**
 * One patient's findings, never part of a group: the specialty forms (every id
 * in the doctor app's `SPECIALTY_FORMS`), chosen teeth and planned dates.
 */
export const PATIENT_FORMS = [
  "ent-exam",
  "gyne-exam",
  "gyne-history",
  "breast-exam",
  "breast-history",
  "eye-exam",
  "eye-history",
  "oncology-exam",
  "oncology-history",
  "oncology-treatment",
  "oncology-staging",
  "cardiac-exam",
  "cardiac-history",
  "diabetes-exam",
  "diabetes-history",
  "endocrine-exam",
  "endocrine-history",
  "child-exam",
  "child-history",
  "rheumatology-exam",
  "vascular-exam",
  "surgery-exam",
  "dental-chart",
  "exam-pictures",
  "eye-glass",
  "diet-goals",
];

function withoutPatientData(c: RxContentV2): RxContentV2 {
  const noTeeth = <T extends { teeth?: string[] }>(items: T[]): T[] =>
    items.map((it) => {
      const { teeth: _teeth, ...rest } = it;
      return rest as T;
    });
  const specialty = Object.fromEntries(Object.entries(c.specialty ?? {}).filter(([id]) => !PATIENT_FORMS.includes(id)));
  return {
    ...c,
    cc: noTeeth(c.cc),
    oe: { ...c.oe, findings: noTeeth(c.oe.findings) },
    inv: noTeeth(c.inv),
    dx: noTeeth(c.dx),
    plan: noTeeth(c.plan).map(({ date: _date, nextDate: _next, ...rest }) => rest),
    specialty: Object.keys(specialty).length ? specialty : undefined,
  };
}

const ID = /^[A-Za-z0-9_-]{8,80}$/;

function stamp(v: unknown): Date {
  const d = new Date(typeof v === "string" || typeof v === "number" ? v : NaN);
  if (Number.isNaN(d.getTime())) throw new ContentError("updatedAt must be a date");
  // A clock far in the future would win every later edit: cap it at now + 1 day.
  const max = Date.now() + 86_400_000;
  return d.getTime() > max ? new Date(max) : d;
}

export function cleanId(v: unknown): string {
  const id = typeof v === "string" ? v.trim() : "";
  if (!ID.test(id)) throw new ContentError("id must be 8–80 letters, digits, - or _");
  return id;
}

/** Only the sections this group may fill, and only those that have something in them. */
export function groupContent(section: GroupSection, raw: unknown): GroupContent {
  const partial = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const full = withoutPatientData(parseContentV2({ ...partial, schemaVersion: 2 }));
  const keys = section === "all" ? TEMPLATE_KEYS : FILLS[section];
  const out: GroupContent = {};
  for (const k of keys) {
    const v = full[k];
    if (k === "oe") {
      const oe = full.oe;
      // Templates keep findings only; an O/E group may also carry vitals it was saved with.
      const vitals = section === "all" ? {} : oe.vitals;
      if (oe.findings.length || Object.keys(vitals).length) out.oe = { vitals, findings: oe.findings };
    } else if (k === "inv" && section === "all") {
      // A template advises tests; this visit's report values stay with the visit.
      const advised = full.inv.filter((i) => i.mode === "advised");
      if (advised.length) out.inv = advised;
    } else if (k === "fu") {
      // A follow-up keeps its day count and phrases, not a calendar date.
      if (full.fu && (full.fu.days || full.fu.texts.length)) out.fu = { ...(full.fu.days ? { days: full.fu.days } : {}), texts: full.fu.texts };
    } else if (Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : false) {
      (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

export function isEmptyContent(c: GroupContent): boolean {
  return Object.keys(c).length === 0;
}

/** A group upsert from the outbox: id, section, name, content, updatedAt. */
export function cleanGroupUpsert(p: Record<string, unknown>): CleanGroup {
  const id = cleanId(p.id);
  const section = p.section;
  if (typeof section !== "string" || !(GROUP_SECTIONS as readonly string[]).includes(section)) {
    throw new ContentError(`section must be one of ${GROUP_SECTIONS.join(", ")}`);
  }
  const name = typeof p.name === "string" ? p.name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME) : "";
  if (!name) throw new ContentError("A group needs a name");
  const content = groupContent(section as GroupSection, p.content);
  if (isEmptyContent(content)) throw new ContentError("A group needs at least one item");
  if (JSON.stringify(content).length > MAX_CONTENT_BYTES) throw new ContentError("This group is too large");
  return { id, section: section as GroupSection, name, content, clientUpdatedAt: stamp(p.updatedAt) };
}

export function cleanStamp(v: unknown): Date {
  return stamp(v);
}
