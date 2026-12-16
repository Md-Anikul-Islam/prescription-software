/**
 * Prescription templates from the new editor: the whole structured content,
 * kept per doctor on this computer. "Save as template" stores the current
 * prescription; applying one fills an empty or current prescription.
 */

import { emptyContent, type RxContentV2 } from "../content";

const PREFIX = "cos.editor.templates.v1.";
const MAX = 60;

export type EditorTemplate = {
  id: string;
  name: string;
  savedAt: string;
  content: RxContentV2;
};

export function loadTemplates(doctorId: string): EditorTemplate[] {
  try {
    const raw = localStorage.getItem(PREFIX + doctorId);
    const list = raw ? (JSON.parse(raw) as EditorTemplate[]) : [];
    return Array.isArray(list) ? list.filter((t) => t && t.id && t.name && t.content?.schemaVersion === 2) : [];
  } catch {
    return [];
  }
}

function saveAll(doctorId: string, list: EditorTemplate[]) {
  localStorage.setItem(PREFIX + doctorId, JSON.stringify(list.slice(0, MAX)));
}

/** What a template keeps: everything but this visit's vitals, reports and dates. */
export function templateContent(c: RxContentV2): RxContentV2 {
  const out: RxContentV2 = { ...emptyContent(), ...(JSON.parse(JSON.stringify(c)) as RxContentV2) };
  out.oe = { vitals: {}, findings: out.oe.findings };
  out.inv = out.inv.filter((i) => i.mode === "advised");
  out.fu = out.fu?.days || out.fu?.texts.length ? { days: out.fu.days, texts: out.fu.texts } : null;
  out.groupsApplied = [];
  return out;
}

/** Saves a template; a template with the same name is replaced. */
export function saveTemplate(doctorId: string, name: string, c: RxContentV2): EditorTemplate {
  const clean = name.trim() || "My template";
  const tpl: EditorTemplate = {
    id: `tpl-${Date.now().toString(36)}`,
    name: clean,
    savedAt: new Date().toISOString(),
    content: templateContent(c),
  };
  const rest = loadTemplates(doctorId).filter((t) => t.name.toLowerCase() !== clean.toLowerCase());
  saveAll(doctorId, [tpl, ...rest]);
  return tpl;
}

export function deleteTemplate(doctorId: string, id: string): EditorTemplate[] {
  const next = loadTemplates(doctorId).filter((t) => t.id !== id);
  saveAll(doctorId, next);
  return next;
}

/** One-line summary: "Dx: … · 3 medicines · 2 advice". */
export function templateSummary(c: RxContentV2): string {
  const bits = [
    c.dx.length ? `Dx: ${c.dx.map((d) => d.label).join(", ")}` : "",
    c.rx.length ? `${c.rx.length} medicine${c.rx.length > 1 ? "s" : ""}` : "",
    c.inv.length ? `${c.inv.length} test${c.inv.length > 1 ? "s" : ""}` : "",
    c.adv.length ? `${c.adv.length} advice` : "",
  ];
  return bits.filter(Boolean).join(" · ");
}
