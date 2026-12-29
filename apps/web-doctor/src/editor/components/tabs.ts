import type { RxContentV2 } from "../content";
import { getSection, type HxSubType, type SectionKey } from "../sections";
import type { EditorSpecialty } from "../sections/specialties/doctorSpecialty";
import { formAtLine, hasSheet, tabForms, type SpecialtyForm } from "../sections/specialties/forms";
import type { EditorTab } from "../store/editorPrefs";
import { getOrgPublicCached } from "../../lib/orgControls";

export type SectionTab = { id: EditorTab; label: string; /** Items in it; a filled form shows ✓. */ count?: number; form?: SpecialtyForm };

/** History types after the specialty's own, in DigitalRx's order. Allergy is in Others. */
const HX_TABS: { type: HxSubType; label: string; with?: HxSubType }[] = [
  { type: "drug", label: "Drug" },
  { type: "investigation", label: "Investigation" },
  { type: "personal", label: "Personal" },
  { type: "family", label: "Family" },
  { type: "surgical", label: "Surgical" },
  { type: "other", label: "Others", with: "allergy" },
];

const SHORT_TITLE: Partial<Record<SectionKey, string>> = { oe: "O/E", plan: "Plan", cc: "Complaint" };

/**
 * The tabs of a section, left to right: the section itself, its groups, the
 * doctor's specialty forms, then (History) one tab per type of history.
 */
export function sectionTabs(section: SectionKey, specialty: EditorSpecialty | null, c: RxContentV2): SectionTab[] {
  const def = getSection(section);
  const forms = tabForms(section, specialty, c).map((form): SectionTab => ({ id: `form:${form.id}`, label: form.title, count: hasSheet(c, form) ? 1 : 0, form }));
  const groups = (label: string): SectionTab[] => (def.noGroups ? [] : [{ id: "groups", label }]);
  if (section === "hx") {
    const n = (...types: (HxSubType | undefined)[]) => c.hx.filter((h) => types.includes(h.subType)).length;
    return [{ id: "list", label: "History", count: n("medical") }, ...groups("Groups"), ...forms, ...HX_TABS.map((t): SectionTab => ({ id: `hx:${t.type}`, label: t.label, count: n(t.type, t.with) }))];
  }
  const teethOpen = getOrgPublicCached().features.dentalChart !== false;
  const teeth: SectionTab[] = teethOpen && section === "cc" && (specialty === "dental" || c.cc.some((x) => x.teeth?.length)) ? [{ id: "teeth", label: "Dental chart" }] : [];
  const extra = [...forms, ...teeth];
  // Two tabs have room for the full title.
  const title = (extra.length > 0 && SHORT_TITLE[section]) || def.title;
  return [{ id: "list", label: title }, ...groups(`${title} groups`), ...extra];
}

/** The tab a pad line opens in. */
export function tabOfLine(section: SectionKey, index: number, c: RxContentV2): EditorTab {
  const form = section === "glass" ? undefined : formAtLine(section, index);
  if (form) return `form:${form.id}`;
  const type = section === "hx" ? c.hx[index]?.subType : undefined;
  const tab = HX_TABS.find((t) => t.type === type || t.with === type);
  return type && tab ? `hx:${tab.type}` : "list";
}
