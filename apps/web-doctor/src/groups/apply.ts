/**
 * Groups and templates as data (pure functions, no MobX or React).
 *
 * A group is a partial prescription: `content` holds only the sections it
 * fills (server rules: apps/api/src/doctor-groups/group-input.ts).
 *
 *   section group   section = cc … fu   fills that section
 *                                       (a medicine group may add advice and a follow-up)
 *   template        section = "all"     fills any section
 *
 * Applying adds what is not there yet. "Replace" first empties the group's
 * own section (a template: every section, but this visit's vitals and report
 * values stay). Picking lets the doctor untick items before applying.
 */

import type { AdvItem, CcItem, DxItem, DietItem, FuContent, HxItem, InvItem, OeFinding, PhysioItem, PlanItem, RxContentV2, RxLine } from "../editor/content";
import { MEALS, newDietItem } from "../editor/sections/dietChart/model.ts";
import { isTopical, joinSlots, parseDuration, parseSlots, timesDailyBn } from "../editor/sections/medicine/dose.ts";
import { normalizeForm, unitForForm } from "../editor/sections/medicine/forms.ts";
import { SPECIALTY_FORMS } from "../editor/sections/specialties/forms/index.ts";
import type { SectionKey } from "../editor/sections/types";

export type { SectionKey };
export type GroupSection = SectionKey | "all";
export type GroupContent = Partial<Omit<RxContentV2, "schemaVersion" | "groupsApplied">>;
/** A platform group line: a label, or a medicine / advice / follow-up extra. */
export type PresetGroupItem = {
  label: string;
  labelBn?: string;
  kind?: "term" | "med" | "adv" | "fu";
  section?: string;
  medicineId?: string;
  brand?: string;
  generic?: string;
  form?: string;
  strength?: string;
  dose?: string;
  duration?: string;
};

/** The list sections, in pad order (O/E lists its findings). */
export const LIST_KEYS = ["cc", "hx", "oe", "inv", "dx", "rx", "physio", "diet", "plan", "adv"] as const;
export type ListKey = (typeof LIST_KEYS)[number];

/** Content keys a group of each section fills (mirrors the server). */
export const FILLS: Record<SectionKey, (keyof GroupContent)[]> = {
  cc: ["cc"],
  hx: ["hx"],
  oe: ["oe"],
  inv: ["inv"],
  dx: ["dx"],
  rx: ["rx", "adv", "fu"],
  // Glasses are one patient's: nothing to keep in a group.
  glass: [],
  physio: ["physio"],
  diet: ["diet"],
  plan: ["plan"],
  adv: ["adv"],
  fu: ["fu"],
};

const TEMPLATE_KEYS: (keyof GroupContent)[] = ["cc", "hx", "oe", "inv", "dx", "rx", "physio", "diet", "plan", "adv", "fu", "custom", "specialty"];

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const same = (a?: string, b?: string) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

// ---------------------------------------------------------------------------
// Items: one row per thing a group adds, for the preview with ticks
// ---------------------------------------------------------------------------

export type GroupItem = {
  /** Stable within the group: "cc:0", "oe.vitals", "fu". */
  ref: string;
  key: keyof GroupContent;
  /** What the row says. */
  text: string;
  /** Section name shown when a group fills more than one. */
  sectionLabel: string;
};

const SECTION_LABEL: Record<string, string> = {
  cc: "Chief complaint",
  hx: "History",
  oe: "On examination",
  inv: "Investigation",
  dx: "Diagnosis",
  rx: "Rx",
  physio: "Physiotherapy",
  diet: "Diet chart",
  plan: "Treatment plan",
  adv: "Advice",
  fu: "Follow-up",
  custom: "Notes",
  specialty: "Specialty",
};

function itemText(key: ListKey, it: unknown): string {
  if (key === "rx") {
    const l = it as RxLine;
    return [l.brand, l.strength, l.dose && `· ${l.dose}`, l.duration && `· ${l.duration}`].filter(Boolean).join(" ");
  }
  if (key === "diet") {
    const d = it as DietItem;
    return [`${MEALS.find((m) => m.key === d.meal)?.label ?? d.meal}: ${d.label}`, d.amount, d.unit].filter(Boolean).join(" ");
  }
  const o = it as { label: string; value?: string; labelBn?: string };
  return o.value ? `${o.label}: ${o.value}` : o.label;
}

/** Every item a group would add, in pad order. */
export function groupItems(content: GroupContent): GroupItem[] {
  const out: GroupItem[] = [];
  for (const key of LIST_KEYS) {
    const list = key === "oe" ? content.oe?.findings : (content[key] as unknown[] | undefined);
    (list ?? []).forEach((it, i) => out.push({ ref: `${key}:${i}`, key, text: itemText(key, it), sectionLabel: SECTION_LABEL[key] }));
    if (key === "oe" && content.oe && Object.keys(content.oe.vitals ?? {}).length) {
      const v = Object.entries(content.oe.vitals).map(([k, x]) => `${k.toUpperCase()} ${x}`);
      out.push({ ref: "oe.vitals", key: "oe", text: `Vitals: ${v.join(", ")}`, sectionLabel: SECTION_LABEL.oe });
    }
  }
  if (content.fu && (content.fu.days || content.fu.texts.length)) {
    const bits = [content.fu.days ? `after ${content.fu.days} days` : "", ...content.fu.texts].filter(Boolean);
    out.push({ ref: "fu", key: "fu", text: `Follow-up ${bits.join(" · ")}`, sectionLabel: SECTION_LABEL.fu });
  }
  for (const [id, items] of Object.entries(content.custom ?? {})) {
    items.forEach((it, i) => out.push({ ref: `custom.${id}:${i}`, key: "custom", text: `${id}: ${it.label}`, sectionLabel: SECTION_LABEL.custom }));
  }
  for (const id of Object.keys(content.specialty ?? {})) {
    out.push({ ref: `specialty.${id}`, key: "specialty", text: `${id} sheet`, sectionLabel: SECTION_LABEL.specialty });
  }
  return out;
}

/** The group with only the picked items (all when `picked` is undefined). */
export function pickContent(content: GroupContent, picked?: ReadonlySet<string>): GroupContent {
  if (!picked) return clone(content);
  const out: GroupContent = {};
  for (const key of LIST_KEYS) {
    if (key === "oe") {
      if (!content.oe) continue;
      const findings = content.oe.findings.filter((_, i) => picked.has(`oe:${i}`));
      const vitals = picked.has("oe.vitals") ? content.oe.vitals : {};
      if (findings.length || Object.keys(vitals).length) out.oe = clone({ vitals, findings });
      continue;
    }
    const list = content[key] as unknown[] | undefined;
    const kept = (list ?? []).filter((_, i) => picked.has(`${key}:${i}`));
    if (kept.length) (out as Record<string, unknown>)[key] = clone(kept);
  }
  if (content.fu && picked.has("fu")) out.fu = clone(content.fu);
  for (const [id, items] of Object.entries(content.custom ?? {})) {
    const kept = items.filter((_, i) => picked.has(`custom.${id}:${i}`));
    if (kept.length) (out.custom ??= {})[id] = clone(kept);
  }
  for (const [id, sheet] of Object.entries(content.specialty ?? {})) {
    if (picked.has(`specialty.${id}`)) (out.specialty ??= {})[id] = clone(sheet);
  }
  return out;
}

export function countItems(content: GroupContent): number {
  return groupItems(content).length;
}

// ---------------------------------------------------------------------------
// From the prescription to a group
// ---------------------------------------------------------------------------

/**
 * The prescription without what belongs to one patient: the specialty forms
 * (LMP, ENT findings…), chosen teeth and planned dates. A group applied to
 * the next patient must not carry them (the server drops them too).
 */
function withoutPatientData(c: RxContentV2): RxContentV2 {
  const out = clone(c);
  for (const it of [...out.cc, ...out.oe.findings, ...out.inv, ...out.dx, ...out.plan]) delete it.teeth;
  for (const p of out.plan) {
    delete p.date;
    delete p.nextDate;
  }
  for (const f of SPECIALTY_FORMS) delete out.specialty?.[f.id];
  return out;
}

/**
 * What "Save as group" keeps from the prescription. A section group takes its
 * section (a medicine group optionally advice and follow-up too); a template
 * takes everything but this visit's vitals, report values and calendar date.
 */
export function contentForGroup(rx: RxContentV2, section: GroupSection, opts: { withExtras?: boolean } = {}): GroupContent {
  const c = withoutPatientData(rx);
  const keys = section === "all" ? TEMPLATE_KEYS : section === "rx" && !opts.withExtras ? (["rx"] as const) : FILLS[section];
  const out: GroupContent = {};
  for (const k of keys) {
    if (k === "oe") {
      const findings = c.oe.findings;
      const vitals = section === "oe" ? c.oe.vitals : {};
      if (findings.length || Object.keys(vitals).length) out.oe = clone({ vitals, findings });
    } else if (k === "inv") {
      const inv = section === "all" ? c.inv.filter((i) => i.mode === "advised") : c.inv;
      if (inv.length) out.inv = clone(inv);
    } else if (k === "fu") {
      if (c.fu && (c.fu.days || c.fu.texts.length)) out.fu = { ...(c.fu.days ? { days: c.fu.days } : {}), texts: [...c.fu.texts] };
    } else {
      const v = c[k];
      if (Array.isArray(v) ? v.length : v && typeof v === "object" && Object.keys(v).length) (out as Record<string, unknown>)[k] = clone(v);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// From a platform preset group to content
// ---------------------------------------------------------------------------

const isMed = (i: PresetGroupItem) => i.kind === "med" || !!i.brand;

/** "5 days" → 5d; free text stays as written. */
function groupDuration(text: string): string {
  const t = text.trim();
  if (parseDuration(t)) return t.toLowerCase().replace(/\s+/g, "");
  if (/^cont(inue|inued)?$/i.test(t)) return "cont";
  const m = /^(\d+)\s*(day|week|month)s?$/i.exec(t);
  return m ? `${m[1]}${m[2][0].toLowerCase()}` : t;
}

/** A medicine line the admin wrote into a group, in the pad's own form, unit and duration. */
function medLine(i: PresetGroupItem): RxLine {
  const form = normalizeForm(i.form ?? "");
  const raw = (i.dose ?? "").trim();
  const slots = parseSlots(raw);
  let dose = slots ? joinSlots(slots) : raw;
  let unit = raw && !slots ? "" : unitForForm(form);
  if (isTopical(form)) {
    unit = "";
    if (slots && dose) dose = timesDailyBn(slots.length === 1 ? Number(slots[0]) || 1 : slots.filter((x) => x !== "0").length);
  }
  return {
    ...(i.medicineId ? { medicineId: i.medicineId } : {}),
    brand: (i.brand || i.label).trim(),
    generic: (i.generic ?? "").trim(),
    form,
    strength: (i.strength ?? "").trim(),
    dose,
    unit,
    timing: "after_food",
    duration: groupDuration(i.duration ?? ""),
    doseSource: "group",
    confirmed: !!dose,
  };
}

const advOf = (i: PresetGroupItem): AdvItem => (i.labelBn && i.labelBn !== i.label ? { label: i.label, labelBn: i.labelBn } : { label: i.label });

/** A platform diet line names its meal: "Lunch: Rice". Without one it goes to breakfast, for the doctor to move. */
function dietOf(i: PresetGroupItem): DietItem {
  const meal = MEALS.find((m) => i.label.toLowerCase().startsWith(`${m.label.toLowerCase()}:`));
  const label = meal ? i.label.slice(meal.label.length + 1).trim() : i.label;
  const { key, time } = meal ?? MEALS[1];
  return newDietItem(key, time, { label, labelBn: i.labelBn });
}

/** Platform groups: labels, or for a medicine group medicine lines with advice and follow-up. */
export function contentFromLabels(section: SectionKey, items: PresetGroupItem[]): GroupContent {
  const all = items.map((i) => ({ ...i, label: (i.label ?? "").trim() || (i.brand ?? "").trim() })).filter((i) => i.label);
  const labels = all.filter((i) => !isMed(i));
  switch (section) {
    case "cc":
      return { cc: labels.map((i): CcItem => ({ label: i.label })) };
    case "hx":
      return { hx: labels.map((i): HxItem => ({ subType: "medical", label: i.label, fields: {} })) };
    case "oe":
      return { oe: { vitals: {}, findings: labels.map((i): OeFinding => ({ label: i.label })) } };
    case "inv":
      return { inv: labels.map((i): InvItem => ({ label: i.label, mode: "advised" })) };
    case "dx":
      return { dx: labels.map((i): DxItem => ({ label: i.label, status: "confirmed" })) };
    case "glass":
      return {};
    case "physio":
      return { physio: labels.map((i): PhysioItem => ({ label: i.label })) };
    case "diet":
      return { diet: labels.map(dietOf) };
    case "plan":
      return { plan: labels.map((i): PlanItem => ({ label: i.label })) };
    case "adv":
      return { adv: labels.map(advOf) };
    case "fu":
      return { fu: { texts: labels.map((i) => i.label) } };
    case "rx": {
      // Without a generic the allergy and same-generic checks cannot see it.
      const rx = all.filter((i) => isMed(i) && (i.generic ?? "").trim()).map(medLine);
      const adv = labels.filter((i) => i.kind === "adv").map(advOf);
      const texts = labels.filter((i) => i.kind === "fu").map((i) => i.label);
      return { ...(rx.length ? { rx } : {}), ...(adv.length ? { adv } : {}), ...(texts.length ? { fu: { texts } } : {}) };
    }
  }
}

/** A whole-prescription template: each line names the section it belongs to. */
export function contentFromTemplate(items: PresetGroupItem[]): GroupContent {
  const out: GroupContent = {};
  const by = new Map<SectionKey, PresetGroupItem[]>();
  for (const it of items) {
    const section = (isMed(it) ? "rx" : it.kind === "adv" || it.kind === "fu" ? it.kind : it.section ?? "") as SectionKey;
    if (!Object.keys(FILLS).includes(section) || (section === "rx" && !isMed(it))) continue;
    const list = by.get(section) ?? [];
    list.push(it);
    by.set(section, list);
  }
  for (const [section, list] of by) Object.assign(out, contentFromLabels(section, list));
  return out;
}

// ---------------------------------------------------------------------------
// Applying a group to a prescription
// ---------------------------------------------------------------------------

function isDup(key: ListKey, list: unknown[], it: unknown): boolean {
  const x = it as { label?: string; brand?: string; strength?: string; subType?: string; meal?: string };
  return list.some((raw) => {
    const y = raw as typeof x;
    if (key === "rx") return same(y.brand, x.brand) && same(y.strength, x.strength);
    if (key === "hx") return same(y.label, x.label) && y.subType === x.subType;
    if (key === "diet") return same(y.label, x.label) && y.meal === x.meal;
    return same(y.label, x.label);
  });
}

export type ApplyResult = { content: RxContentV2; added: number };

/** Empties one section, or (for "all") every section but this visit's vitals and report values. */
function clearFor(c: RxContentV2, replace: GroupSection) {
  const keys: ListKey[] = replace === "all" ? [...LIST_KEYS] : replace === "fu" || replace === "glass" ? [] : [replace];
  for (const key of keys) {
    if (key === "oe") c.oe.findings = [];
    else if (key === "inv") c.inv = c.inv.filter((i) => i.mode === "report");
    else (c[key] as unknown[]) = [];
  }
  if (replace === "all" || replace === "fu") c.fu = null;
}

/**
 * The prescription with a group applied. Items already written are not added
 * twice; a vital or follow-up the doctor set is kept unless replacing.
 * `replace` names what to empty first: the group's section, or "all" for a template.
 */
export function applyGroup(base: RxContentV2, add: GroupContent, opts: { replace?: GroupSection; groupId?: string } = {}): ApplyResult {
  const c = clone(base);
  let added = 0;
  if (opts.replace) clearFor(c, opts.replace);
  const replacing = (k: keyof GroupContent) => opts.replace === "all" || opts.replace === k;

  for (const key of LIST_KEYS) {
    const items = key === "oe" ? add.oe?.findings : (add[key] as unknown[] | undefined);
    const target = (key === "oe" ? c.oe.findings : c[key]) as unknown[];
    for (const it of items ?? []) {
      if (isDup(key, target, it)) continue;
      target.push(clone(it));
      added++;
    }
  }
  for (const [k, v] of Object.entries(add.oe?.vitals ?? {})) {
    const vk = k as keyof RxContentV2["oe"]["vitals"];
    if (v && (replacing("oe") || !c.oe.vitals[vk])) {
      c.oe.vitals[vk] = v;
      added++;
    }
  }
  if (add.fu) {
    const fu: FuContent = c.fu ? clone(c.fu) : { texts: [] };
    if (add.fu.days && (replacing("fu") || (!fu.days && !fu.date))) {
      fu.days = add.fu.days;
      delete fu.date;
      added++;
    }
    for (const t of add.fu.texts) {
      if (!fu.texts.some((x) => same(x, t))) {
        fu.texts.push(t);
        added++;
      }
    }
    c.fu = fu.date || fu.days || fu.texts.length ? fu : null;
  }
  for (const [id, items] of Object.entries(add.custom ?? {})) {
    const list = ((c.custom ??= {})[id] ??= []);
    for (const it of items) {
      if (list.some((x) => same(x.label, it.label))) continue;
      list.push(clone(it));
      added++;
    }
  }
  for (const [id, sheet] of Object.entries(add.specialty ?? {})) {
    const target = ((c.specialty ??= {})[id] ??= {});
    for (const [f, v] of Object.entries(sheet)) {
      if (v && (replacing("specialty") || !target[f])) {
        target[f] = v;
        added++;
      }
    }
  }
  if (opts.groupId && added > 0 && !c.groupsApplied.includes(opts.groupId)) c.groupsApplied.push(opts.groupId);
  return { content: c, added };
}

/** One-line summary: "Dx: Viral fever · 3 medicines · 2 advice". */
export function summary(content: GroupContent): string {
  const n = (k: ListKey) => (k === "oe" ? content.oe?.findings.length ?? 0 : ((content[k] as unknown[] | undefined)?.length ?? 0));
  const bits = [
    content.dx?.length ? `Dx: ${content.dx.map((d) => d.label).join(", ")}` : "",
    n("cc") ? `${n("cc")} complaint${n("cc") > 1 ? "s" : ""}` : "",
    n("rx") ? `${n("rx")} medicine${n("rx") > 1 ? "s" : ""}` : "",
    n("inv") ? `${n("inv")} test${n("inv") > 1 ? "s" : ""}` : "",
    n("physio") ? `${n("physio")} physiotherapy` : "",
    n("diet") ? `${n("diet")} food${n("diet") > 1 ? "s" : ""}` : "",
    n("adv") ? `${n("adv")} advice` : "",
    content.fu ? "follow-up" : "",
  ];
  const text = bits.filter(Boolean).join(" · ");
  return text || `${countItems(content)} items`;
}

// ---------------------------------------------------------------------------
// How much of a group is written, and taking it back out
// ---------------------------------------------------------------------------

export type GroupStatus = { written: number; total: number };

/**
 * How many of the group's items the prescription already has, so a group can
 * show "3 of 5 written" and offer Remove when all are in. Vitals and specialty
 * sheets are values, not items, and are not counted.
 */
export function groupStatus(base: RxContentV2, add: GroupContent): GroupStatus {
  let written = 0;
  let total = 0;
  for (const key of LIST_KEYS) {
    const items = key === "oe" ? add.oe?.findings : (add[key] as unknown[] | undefined);
    const target = (key === "oe" ? base.oe.findings : base[key]) as unknown[];
    for (const it of items ?? []) {
      total++;
      if (isDup(key, target, it)) written++;
    }
  }
  for (const t of add.fu?.texts ?? []) {
    total++;
    if (base.fu?.texts.some((x) => same(x, t))) written++;
  }
  if (add.fu?.days) {
    total++;
    if (base.fu?.days === add.fu.days) written++;
  }
  for (const [id, items] of Object.entries(add.custom ?? {})) {
    for (const it of items) {
      total++;
      if ((base.custom?.[id] ?? []).some((x) => same(x.label, it.label))) written++;
    }
  }
  return { written, total };
}

/**
 * The prescription without the group's items: what "Remove" on a group or an
 * applied template does. Items are matched as when applying (label, or brand
 * and strength), so an item the doctor edited after adding stays only if its
 * label changed. This visit's vitals are never removed.
 */
export function removeGroup(base: RxContentV2, add: GroupContent, groupId?: string): { content: RxContentV2; removed: number } {
  const c = clone(base);
  let removed = 0;
  for (const key of LIST_KEYS) {
    const items = (key === "oe" ? add.oe?.findings : (add[key] as unknown[] | undefined)) ?? [];
    if (!items.length) continue;
    const list = (key === "oe" ? c.oe.findings : c[key]) as unknown[];
    const kept = list.filter((it) => !isDup(key, items, it));
    removed += list.length - kept.length;
    if (key === "oe") c.oe.findings = kept as OeFinding[];
    else (c[key] as unknown[]) = kept;
  }
  if (add.fu && c.fu) {
    const texts = c.fu.texts.filter((t) => !add.fu!.texts.some((x) => same(x, t)));
    removed += c.fu.texts.length - texts.length;
    const fu: FuContent = { ...c.fu, texts };
    if (add.fu.days && fu.days === add.fu.days) {
      delete fu.days;
      removed++;
    }
    c.fu = fu.date || fu.days || fu.texts.length ? fu : null;
  }
  for (const [id, items] of Object.entries(add.custom ?? {})) {
    const list = c.custom?.[id];
    if (!list) continue;
    const kept = list.filter((x) => !items.some((it) => same(x.label, it.label)));
    removed += list.length - kept.length;
    c.custom![id] = kept;
  }
  if (groupId) c.groupsApplied = c.groupsApplied.filter((g) => g !== groupId);
  return { content: c, removed };
}
