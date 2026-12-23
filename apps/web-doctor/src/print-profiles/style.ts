import type { BodyConfig, BodySection, BoxStyle, BuiltinSection, ElementKey, ElementStyle, PartSetting, PartStyle, PrintProfileConfig, StyleOverride, TextStyle } from "./types";

/**
 * How a section part gets its look, from the bottom up:
 * 1. the element's base (titles are bold, everything else plain, no box),
 * 2. the body-wide style for that element (`BodyConfig.style`), set once for all sections,
 * 3. what this section changes (`PartSetting.style`).
 * Text that a part leaves unset (font, size, colour) inherits from the section box, then the page.
 */

export const ELEMENT_KEYS: ElementKey[] = ["section", "title", "list", "entity", "note"];

export const ELEMENT_LABELS: Record<ElementKey, string> = {
  section: "Section",
  title: "Title",
  list: "List",
  entity: "Item",
  note: "Note",
};

export function baseText(over: Partial<TextStyle> = {}): TextStyle {
  return { font: "", fontBn: "", size: null, sizeUnit: "pt", bold: false, italic: false, underline: false, uppercase: false, color: "", highlight: "", align: "left", ...over };
}

export const NO_BOX: BoxStyle = { margin: null, padding: null, border: null, background: "", radius: null };

export function baseElement(over: StyleOverride = {}): ElementStyle {
  return { ...baseText(), ...NO_BOX, ...over };
}

/** What each element looks like before anything is changed. */
export const ELEMENT_BASE: Record<ElementKey, ElementStyle> = {
  section: baseElement(),
  title: baseElement({ bold: true }),
  list: baseElement(),
  entity: baseElement(),
  note: baseElement(),
};

export const STYLE_KEYS = Object.keys(baseElement()) as (keyof ElementStyle)[];

export const emptyBodyStyle = (): Record<ElementKey, StyleOverride> => ({ section: {}, title: {}, list: {}, entity: {}, note: {} });

type SectionKind = Pick<BodySection, "kind"> & { builtin?: BuiltinSection };

/**
 * The body-wide element a section part follows. ℞ generic, schedule, duration and remarks,
 * and the signature label, follow none: they take only the section's font.
 */
export function partFamily(s: SectionKind, key: string): ElementKey | null {
  if (key === "title" && s.kind === "builtin" && s.builtin === "signature") return null;
  return (ELEMENT_KEYS as string[]).includes(key) ? (key as ElementKey) : null;
}

/** The look a part has before this section changes it (base + body-wide). */
export function inheritedStyle(body: BodyConfig["style"], s: SectionKind, key: string): ElementStyle {
  const fam = partFamily(s, key);
  return fam ? { ...ELEMENT_BASE[fam], ...body[fam] } : baseElement();
}

export function resolvePart(body: BodyConfig["style"], s: SectionKind, key: string, setting: PartSetting): PartStyle {
  return { ...inheritedStyle(body, s, key), ...setting.style, show: setting.show, width: setting.width };
}

/** Every part of a section, worked out for printing. */
export function resolveParts(cfg: PrintProfileConfig, s: BodySection): Record<string, PartStyle> {
  const kind: SectionKind = s.kind === "builtin" ? { kind: s.kind, builtin: s.builtin } : { kind: s.kind };
  const out: Record<string, PartStyle> = {};
  for (const [k, p] of Object.entries(s.style.parts)) out[k] = resolvePart(cfg.body.style, kind, k, p);
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields of `full` that differ from `base`: what needs storing. */
export function diffStyle(full: StyleOverride, base: ElementStyle): StyleOverride {
  const out: StyleOverride = {};
  for (const k of STYLE_KEYS) {
    if (k in full && !same(full[k], base[k])) (out as Record<string, unknown>)[k] = full[k];
  }
  return out;
}

/** The fields that differ between two looks (what a control changed). */
export function changedKeys(next: StyleOverride, prev: StyleOverride): StyleOverride {
  const out: StyleOverride = {};
  for (const k of STYLE_KEYS) {
    if (k in next && !same(next[k], prev[k])) (out as Record<string, unknown>)[k] = next[k];
  }
  return out;
}

/** The "line under the title": a thin rule below it. */
export const TITLE_RULE: StyleOverride = {
  border: { top: false, right: false, bottom: true, left: false, line: "solid", width: 0.75, wu: "px", color: "" },
  padding: { top: 0, right: 0, bottom: 0.5, left: 0, u: "mm" },
};

export const hasTitleRule = (t: ElementStyle) => !!t.border?.bottom && !t.border.top && !t.border.left && !t.border.right;
