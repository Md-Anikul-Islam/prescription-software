import { makeAutoObservable, toJS } from "mobx";
import { emptyContent, type FuContent, type RxContentV2 } from "../content";
import { CORE_SECTIONS, getModule, type SectionKey, type VitalKey } from "../sections";

/** Sections whose items are a plain list in content (O/E edits its findings). */
export type ListKey = Exclude<SectionKey, "fu">;

/**
 * The prescription being edited. Holds data in the `RxContentV2` shape, so
 * saving needs no mapping (STATE_MANAGEMENT.md §4). Section editors call the
 * actions below; search-and-add actions arrive with E-03 onward.
 */
export class RxDocument {
  content: RxContentV2;

  constructor(initial?: RxContentV2) {
    this.content = initial ? structuredClone(initial) : emptyContent();
    makeAutoObservable(this, {}, { autoBind: true });
  }

  /** Item count for a section header. Reads only that section. */
  count(key: SectionKey): number {
    return getModule(key).count(this.content);
  }

  get total(): number {
    return CORE_SECTIONS.reduce((n, m) => n + m.count(this.content), 0);
  }

  // --- list items ------------------------------------------------------------

  private list(key: ListKey): unknown[] {
    return key === "oe" ? this.content.oe.findings : this.content[key];
  }

  removeItem(key: ListKey, index: number) {
    const l = this.list(key);
    if (index >= 0 && index < l.length) l.splice(index, 1);
  }

  /** Moves an item up (-1) or down (+1) in its section. */
  moveItem(key: ListKey, index: number, dir: -1 | 1) {
    const l = this.list(key);
    const j = index + dir;
    if (index < 0 || j < 0 || index >= l.length || j >= l.length) return;
    [l[index], l[j]] = [l[j], l[index]];
  }

  updateItem<K extends ListKey>(key: K, index: number, patch: Partial<RxContentV2[K] extends (infer T)[] ? T : never>) {
    const item = this.list(key)[index];
    if (item && typeof item === "object") Object.assign(item, patch);
  }

  // --- section-specific -------------------------------------------------------

  setVital(key: VitalKey, value: string) {
    const v = value.trim();
    if (v) this.content.oe.vitals[key] = v;
    else delete this.content.oe.vitals[key];
  }

  setFollowUp(patch: Partial<FuContent>) {
    const fu = { ...(this.content.fu ?? { texts: [] }), ...patch };
    for (const k of ["date", "days"] as const) if (fu[k] === undefined) delete fu[k];
    this.content.fu = fu.date || fu.days || fu.texts.length ? fu : null;
  }

  addCustomItem(sectionId: string, label: string) {
    const text = label.trim();
    if (!text) return;
    // Assign first, then read back: MobX stores an observable copy of what is assigned.
    if (!this.content.custom) this.content.custom = {};
    if (!this.content.custom[sectionId]) this.content.custom[sectionId] = [];
    this.content.custom[sectionId].push({ label: text });
  }

  removeCustomItem(sectionId: string, index: number) {
    this.content.custom?.[sectionId]?.splice(index, 1);
  }

  setSpecialtyField(specialtyId: string, fieldId: string, value: string) {
    if (!this.content.specialty) this.content.specialty = {};
    if (!this.content.specialty[specialtyId]) this.content.specialty[specialtyId] = {};
    const sheet = this.content.specialty[specialtyId];
    if (value) sheet[fieldId] = value;
    else delete sheet[fieldId];
  }

  replace(content: RxContentV2) {
    this.content = structuredClone(content);
  }

  /** Plain snapshot for save, autosave and print. */
  toContent(): RxContentV2 {
    return toJS(this.content);
  }
}
