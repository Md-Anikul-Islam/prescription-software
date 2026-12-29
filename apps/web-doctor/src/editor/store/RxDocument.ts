import { makeAutoObservable, toJS } from "mobx";
import { applyGroup, removeGroup, type GroupContent, type GroupSection } from "../../groups/apply";
import { emptyContent, upgradeContent, type FuContent, type OeFinding, type RxContentV2 } from "../content";
import { CORE_SECTIONS, getModule, type SectionKey, type VitalKey } from "../sections";
import { VITALS_LINE_INDEX } from "../sections/onExamination/model";
import { blockAt, formAtLine } from "../sections/specialties/forms";

/** Sections whose items are a plain list in content (O/E edits its findings). */
export type ListKey = Exclude<SectionKey, "fu" | "glass">;

/** The item type of a section list. */
export type ItemOf<K extends ListKey> = K extends "oe" ? OeFinding : RxContentV2[K] extends (infer T)[] ? T : never;

/**
 * The prescription being edited. Holds data in the `RxContentV2` shape, so
 * saving needs no mapping (STATE_MANAGEMENT.md §4). Section editors call the
 * actions below; search-and-add actions arrive with E-03 onward.
 */
/** The last group or template applied, so it can be undone while nothing else changed. */
export type LastApply = { name: string; added: number; before: RxContentV2; after: string };

export class RxDocument {
  content: RxContentV2;
  lastApply: LastApply | null = null;

  constructor(initial?: RxContentV2) {
    this.content = initial ? upgradeContent(structuredClone(toJS(initial))) : emptyContent();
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

  /**
   * Adds an item to a section list and returns its index. A label already in
   * the list is not added twice; its index is returned instead.
   */
  addItem<K extends ListKey>(key: K, item: ItemOf<K>): number {
    const l = this.list(key) as Array<{ label?: string; brand?: string; strength?: string }>;
    const it = item as { label?: string; brand?: string; strength?: string };
    const same = (a: string | undefined, b: string | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
    const dup =
      key === "rx"
        ? l.findIndex((x) => same(x.brand, it.brand) && same(x.strength, it.strength))
        : key === "hx"
          ? l.findIndex((x) => same(x.label, it.label) && (x as { subType?: string }).subType === (item as { subType?: string }).subType)
          : key === "diet"
            ? l.findIndex((x) => same(x.label, it.label) && (x as { meal?: string }).meal === (item as { meal?: string }).meal)
            : l.findIndex((x) => same(x.label, it.label));
    if (dup >= 0) return dup;
    l.push(it);
    return l.length - 1;
  }

  removeItem(key: ListKey, index: number) {
    const l = this.list(key);
    if (index >= 0 && index < l.length) l.splice(index, 1);
  }

  /**
   * Removes one pad line of a section: a list item, the O/E vitals line
   * (clears the vitals), the follow-up line (clears the follow-up) or a line
   * of a specialty form (clears that part of the form).
   */
  removePadLine(key: SectionKey, index: number) {
    const form = formAtLine(key, index);
    if (form) blockAt(form, index)?.fields.forEach((f) => this.setSpecialtyField(form.id, f.id, ""));
    else if (key === "fu") this.content.fu = null;
    else if (key === "oe" && index === VITALS_LINE_INDEX) this.content.oe.vitals = {};
    else if (key !== "glass") this.removeItem(key, index);
  }

  /** Moves an item up (-1) or down (+1) in its section. */
  moveItem(key: ListKey, index: number, dir: -1 | 1) {
    const l = this.list(key);
    const j = index + dir;
    if (index < 0 || j < 0 || index >= l.length || j >= l.length) return;
    [l[index], l[j]] = [l[j], l[index]];
  }

  /** Swaps two items: neighbours in a sub-list (History → Family) may be apart in the section's list. */
  swapItems(key: ListKey, i: number, j: number) {
    const l = this.list(key);
    if (i < 0 || j < 0 || i >= l.length || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
  }

  updateItem<K extends ListKey>(key: K, index: number, patch: Partial<ItemOf<K>>) {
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

  addCustomItem(sectionId: string, label: string, note?: string) {
    const text = label.trim();
    if (!text) return;
    // Assign first, then read back: MobX stores an observable copy of what is assigned.
    if (!this.content.custom) this.content.custom = {};
    if (!this.content.custom[sectionId]) this.content.custom[sectionId] = [];
    const n = note?.trim();
    this.content.custom[sectionId].push(n ? { label: text, note: n } : { label: text });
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
    // An emptied sheet goes away, so the prescription does not count as written.
    if (!Object.keys(sheet).length) delete this.content.specialty[specialtyId];
  }

  replace(content: RxContentV2) {
    this.content = upgradeContent(structuredClone(toJS(content)));
    this.lastApply = null;
  }

  /** Starts a blank prescription. */
  clear() {
    this.content = emptyContent();
    this.lastApply = null;
  }

  // --- groups and templates ---------------------------------------------------

  /**
   * Applies a group or template (see groups/apply.ts): adds what is not there
   * yet, or first empties `replace`. Returns how many items it added.
   */
  applyGroup(name: string, add: GroupContent, opts: { replace?: GroupSection; groupId?: string } = {}): number {
    const before = toJS(this.content);
    const r = applyGroup(before, add, opts);
    if (r.added === 0 && !opts.replace) return 0;
    this.content = r.content;
    this.lastApply = { name, added: r.added, before: structuredClone(before), after: JSON.stringify(r.content) };
    return r.added;
  }

  /**
   * Takes a group's or template's items back out (Remove on a group, × on an
   * applied template). Undo puts them back while nothing else changed.
   */
  removeGroup(name: string, add: GroupContent, groupId?: string): number {
    const before = toJS(this.content);
    const r = removeGroup(before, add, groupId);
    if (r.removed === 0 && !(groupId && before.groupsApplied.includes(groupId))) return 0;
    this.content = r.content;
    this.lastApply = { name, added: -r.removed, before: structuredClone(before), after: JSON.stringify(r.content) };
    return r.removed;
  }

  /** True while the last apply can still be undone: nothing was changed after it. */
  get canUndoApply(): boolean {
    return !!this.lastApply && this.lastApply.after === JSON.stringify(this.content);
  }

  undoApply() {
    if (!this.canUndoApply || !this.lastApply) return;
    this.content = this.lastApply.before;
    this.lastApply = null;
  }

  /** True when nothing has been written in any section. */
  get isEmpty(): boolean {
    const c = this.content;
    const custom = Object.values(c.custom ?? {}).some((l) => l.length);
    const specialty = Object.values(c.specialty ?? {}).some((s) => Object.keys(s).length);
    return this.total === 0 && !custom && !specialty;
  }

  /**
   * True when the doctor has written something beyond the vitals the visit
   * starts with: what is worth keeping as a draft.
   */
  get hasWriting(): boolean {
    if (this.isEmpty) return false;
    const c = this.content;
    const vitalsOnly = this.total === 1 && c.oe.findings.length === 0 && Object.values(c.oe.vitals).some(Boolean);
    if (!vitalsOnly) return true;
    return Object.values(c.custom ?? {}).some((l) => l.length) || Object.values(c.specialty ?? {}).some((s) => Object.keys(s).length);
  }

  /** Plain snapshot for save, autosave and print. */
  toContent(): RxContentV2 {
    return toJS(this.content);
  }
}
