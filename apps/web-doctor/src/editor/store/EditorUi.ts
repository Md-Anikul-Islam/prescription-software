import { makeAutoObservable, toJS } from "mobx";
import {
  defaultScreenLayout,
  getSection,
  type PadColumn,
  type ScreenLayout,
  type SectionKey,
} from "../sections";
import { editorSpecialty, type EditorSpecialty } from "../sections/specialties/doctorSpecialty";
import { FIRST_MARK, type MarkPart } from "../sections/shared/highlight";
import type { EditorPrefs, EditorTab } from "./editorPrefs";
import { getOrgPublicCached } from "../../lib/orgControls";

export type ActiveSection = {
  section: SectionKey;
  tab: EditorTab;
  /** Item to highlight in the editor; -1 is the O/E vitals line. */
  itemIndex?: number;
};

/** Editor UI state: open section, tab memory, screen layout (§3.1, §3.2). */
export class EditorUi {
  layout: ScreenLayout;
  lastTab: EditorPrefs["lastTab"];
  marks: EditorPrefs["marks"];
  active: ActiveSection | null = null;
  layoutOpen = false;
  /** Rx line being edited in place on the pad (popover under the line), or null. */
  rxLine: number | null = null;
  /** The doctor's specialty, when it has special editors (tooth chart, ENT tab…). */
  readonly specialty: EditorSpecialty | null;
  /** Building a group: what belongs to one patient (teeth, forms, dates) is not offered. */
  readonly forGroup: boolean;

  constructor(prefs: EditorPrefs, opts: { specialty?: string; forGroup?: boolean } = {}) {
    this.specialty = editorSpecialty(opts.specialty);
    this.forGroup = !!opts.forGroup;
    this.layout = prefs.layout;
    this.lastTab = prefs.lastTab;
    this.marks = prefs.marks;
    makeAutoObservable(this, {}, { autoBind: true });
  }

  // --- highlight colours ----------------------------------------------------

  /** The colour one click on the marker gives in this section. */
  markColor(section: SectionKey, part: MarkPart): string {
    return this.marks[section]?.[part] ?? FIRST_MARK;
  }

  setMarkColor(section: SectionKey, part: MarkPart, color: string) {
    this.marks[section] = { ...this.marks[section], [part]: color };
  }

  // --- open / close ---------------------------------------------------------

  /** Opens a section; without a tab, it reopens the tab last used there. */
  open(section: SectionKey, tab?: EditorTab, itemIndex?: number) {
    const t = tab ?? this.lastTab[section] ?? "list";
    this.lastTab[section] = t;
    this.active = { section, tab: t, itemIndex };
    this.layoutOpen = false;
    this.rxLine = null;
  }

  /** Edits one Rx line in place on the pad; closes the section panel. */
  openRxLine(index: number) {
    this.active = null;
    this.layoutOpen = false;
    this.rxLine = index;
  }

  closeRxLine() {
    this.rxLine = null;
  }

  /** Keeps open editors pointing at the right item after one is removed from a section. */
  itemRemoved(section: SectionKey, index: number) {
    if (section === "rx" && this.rxLine != null) {
      if (this.rxLine === index) this.rxLine = null;
      else if (this.rxLine > index) this.rxLine -= 1;
    }
    const a = this.active;
    if (a?.section === section && a.itemIndex != null && a.itemIndex >= 0) {
      if (a.itemIndex === index) this.active = { ...a, itemIndex: undefined };
      else if (a.itemIndex > index) this.active = { ...a, itemIndex: a.itemIndex - 1 };
    }
  }

  close() {
    this.active = null;
  }

  /** Switches the open section to another of its tabs. */
  setTab(tab: EditorTab) {
    if (!this.active) return;
    this.lastTab[this.active.section] = tab;
    this.active = { ...this.active, tab, itemIndex: undefined };
  }

  isActive(section: SectionKey): boolean {
    return this.active?.section === section;
  }

  isHighlighted(section: SectionKey, index: number): boolean {
    if (section === "rx" && this.rxLine === index) return true;
    return this.active?.section === section && this.active.itemIndex === index;
  }

  // --- layout drawer ----------------------------------------------------------

  applyPrefs(prefs: EditorPrefs) {
    this.layout = prefs.layout;
    this.lastTab = prefs.lastTab;
    this.marks = prefs.marks;
  }

  setLayoutOpen(open: boolean) {
    this.layoutOpen = open;
    if (open) {
      this.active = null;
      this.rxLine = null;
    }
  }

  setColumns(columns: 1 | 2) {
    this.layout.columns = columns;
  }

  isHidden(key: SectionKey): boolean {
    const features = getOrgPublicCached().features;
    if (key === "glass" && features.eyeGlass === false) return true;
    if (key === "diet" && features.dietChart === false) return true;
    if (key === "physio" && features.physiotherapy === false) return true;
    return this.layout.hidden.includes(key);
  }

  setHidden(key: SectionKey, hidden: boolean) {
    if (hidden && !getSection(key).hideable) return;
    const rest = this.layout.hidden.filter((k) => k !== key);
    this.layout.hidden = hidden ? [...rest, key] : rest;
  }

  columnOf(key: SectionKey): PadColumn {
    return this.layout.left.includes(key) ? "left" : "right";
  }

  /** Moves a section up (-1) or down (+1) within its column. */
  move(key: SectionKey, dir: -1 | 1) {
    const list = this.layout[this.columnOf(key)];
    const i = list.indexOf(key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
  }

  /** Moves a section to the end of the other column. */
  moveToColumn(key: SectionKey, column: PadColumn) {
    if (this.columnOf(key) === column) return;
    const from = column === "left" ? "right" : "left";
    this.layout[from] = this.layout[from].filter((k) => k !== key);
    this.layout[column].push(key);
  }

  resetLayout() {
    this.layout = defaultScreenLayout(this.specialty);
  }

  /**
   * Visible sections per rendered column. One-column mode shows left then
   * right. Glasses, physiotherapy or a diet chart written by a colleague shows
   * even where the doctor does not use that section: it prints.
   */
  columns(written: (key: SectionKey) => boolean): SectionKey[][] {
    const visible = (list: SectionKey[]) => list.filter((k) => !this.layout.hidden.includes(k) || (!!getSection(k).specialties && written(k)));
    const left = visible(this.layout.left);
    const right = visible(this.layout.right);
    return this.layout.columns === 1 ? [[...left, ...right]] : [left, right];
  }

  /**
   * Plain snapshot for persistence. `toJS` runs inside the getter so the
   * computed tracks every field it copies; `toJS` on a plain wrapper object
   * would not look inside it, and a reaction on it would never fire.
   */
  get prefs(): EditorPrefs {
    return { version: 1, layout: toJS(this.layout), lastTab: toJS(this.lastTab), marks: toJS(this.marks) };
  }
}
