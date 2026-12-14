/** Doctor-owned Rx templates (local to this PC). */

import type { RxLineDraft } from "../api/types";
import type { RxTemplate, TemplateMed } from "./rxTemplates";

const KEY = "cos.doctor.personalTemplates.v1";
const MAX = 12;

export type PersonalTemplate = RxTemplate & {
  savedAt: string;
};

export function loadPersonalTemplates(): PersonalTemplate[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PersonalTemplate[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t) => t && t.id && t.label && Array.isArray(t.meds))
      .slice(0, MAX);
  } catch {
    return [];
  }
}

function saveAll(list: PersonalTemplate[]) {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
}

export function deletePersonalTemplate(id: string): PersonalTemplate[] {
  const next = loadPersonalTemplates().filter((t) => t.id !== id);
  saveAll(next);
  return next;
}

export function savePersonalTemplate(input: {
  label: string;
  chiefComplaint: string;
  diagnosis: string;
  advice: string;
  adviceBn: string;
  followUpDays: number | null;
  lines: RxLineDraft[];
}): PersonalTemplate {
  const label = input.label.trim() || "My template";
  const meds: TemplateMed[] = input.lines.map((l) => ({
    query: [l.brand, l.strength].filter(Boolean).join(" ").trim() || l.generic || l.brand,
    dose: l.dose || "1 tab",
    frequency: String(l.frequency || "Once daily"),
    durationDays: Number(l.durationDays) || 5,
    instruction: l.instruction || "",
    instructionBn: l.instructionBn || "",
  }));
  const tpl: PersonalTemplate = {
    id: `mine-${Date.now().toString(36)}`,
    label,
    specialty: "Personal",
    chiefComplaint: input.chiefComplaint || "",
    diagnosis: input.diagnosis || "",
    advice: input.advice || "",
    adviceBn: input.adviceBn || "",
    followUpDays: input.followUpDays,
    meds,
    savedAt: new Date().toISOString(),
  };
  const prev = loadPersonalTemplates().filter(
    (t) => t.label.toLowerCase() !== label.toLowerCase()
  );
  saveAll([tpl, ...prev]);
  return tpl;
}
