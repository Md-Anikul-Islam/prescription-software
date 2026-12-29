import { baseElement, baseText, diffStyle, ELEMENT_BASE, ELEMENT_KEYS, emptyBodyStyle, partFamily, STYLE_KEYS, TITLE_RULE } from "./style.ts";
import type {
  BarcodeConfig,
  BandConfig,
  BodyConfig,
  BodySection,
  BorderStyle,
  BuiltinSection,
  ElementStyle,
  Len,
  LenUnit,
  ListMarker,
  PaperSize,
  PartSetting,
  PatientField,
  PatientFieldKey,
  PrintProfileConfig,
  SectionStyle,
  Sides,
  SigPart,
  StyleOverride,
  TextStyle,
} from "./types";
import { FONT_UNITS, fontLimits, len } from "./units.ts";

export { baseText } from "./style.ts";

export const PAPER_MM: Record<Exclude<PaperSize, "custom">, [number, number]> = {
  A4: [210, 297],
  A5: [148, 210],
  Letter: [215.9, 279.4],
};

export const FONT_FAMILIES = [
  { label: "Noto Sans (EN + বাংলা)", value: '"Noto Sans", "Noto Sans Bengali", sans-serif' },
  { label: "Noto Serif", value: '"Noto Serif", "Noto Sans Bengali", serif' },
  { label: "Noto Sans Bengali", value: '"Noto Sans Bengali", sans-serif' },
  { label: "Arial", value: "Arial, sans-serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Times New Roman", value: '"Times New Roman", serif' },
  { label: "Courier New", value: '"Courier New", monospace' },
];

/** Fonts for Bangla letters (English letters keep the main font). Loaded with the sheet. */
export const BANGLA_FONTS = [
  { label: "Noto Sans Bengali", value: '"Noto Sans Bengali"' },
  { label: "Noto Serif Bengali", value: '"Noto Serif Bengali"' },
  { label: "Hind Siliguri", value: '"Hind Siliguri"' },
  { label: "Tiro Bangla", value: '"Tiro Bangla"' },
  { label: "Baloo Da 2", value: '"Baloo Da 2"' },
];
export const BANGLA_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Noto+Serif+Bengali:wght@400;600;700&family=Hind+Siliguri:wght@400;600;700&family=Tiro+Bangla&family=Baloo+Da+2:wght@400;600;700&display=swap";

export const BUILTIN_LABELS: Record<BuiltinSection, string> = {
  chiefComplaint: "Chief complaints",
  history: "History",
  onExamination: "On examination",
  investigations: "Investigations",
  diagnosis: "Diagnosis",
  rx: "℞",
  advice: "Advice",
  followUp: "Follow-up",
  signature: "Signature",
};

export const PATIENT_FIELD_LABELS: Record<PatientFieldKey, string> = {
  name: "Name",
  id: "ID",
  age: "Age",
  sex: "Sex",
  dob: "Date of birth",
  phone: "Phone",
  weight: "Weight",
  height: "Height",
  bloodGroup: "Blood group",
  address: "Address",
  date: "Date",
  serial: "Serial",
};

const DEFAULT_PATIENT_SHOWN: PatientFieldKey[] = ["name", "age", "sex", "weight", "id", "date"];

/** Fields that can be inserted into header, footer and custom text: `{{key}}`. */
export const FIELD_TOKENS: { key: string; label: string; kind: "text" | "image" }[] = [
  { key: "doctor.name", label: "Doctor name", kind: "text" },
  { key: "doctor.qualification", label: "Qualification", kind: "text" },
  { key: "doctor.bmdc", label: "BMDC number", kind: "text" },
  { key: "doctor.phone", label: "Doctor phone", kind: "text" },
  { key: "doctor.signature", label: "Signature (image)", kind: "image" },
  { key: "chamber.name", label: "Chamber name", kind: "text" },
  { key: "chamber.address", label: "Chamber address", kind: "text" },
  { key: "chamber.phone", label: "Chamber phone", kind: "text" },
  { key: "chamber.hours", label: "Visiting hours", kind: "text" },
  { key: "chamber.logo", label: "Chamber logo (image)", kind: "image" },
  { key: "rx.date", label: "Prescription date", kind: "text" },
  { key: "rx.verifyCode", label: "Verify code", kind: "text" },
  { key: "rx.id", label: "Prescription ID", kind: "text" },
  { key: "rx.qr", label: "QR code (image)", kind: "image" },
];

export const MARKERS: { value: ListMarker; label: string }[] = [
  { value: "bullet", label: "•" },
  { value: "dash", label: "–" },
  { value: "arrow", label: "➤" },
  { value: "number", label: "1." },
  { value: "none", label: "None" },
];

export const SIG_LABELS: Record<SigPart, string> = { dose: "Schedule", duration: "Duration", remarks: "Remarks" };

// ---------------------------------------------------------------------------
// Section parts: the pieces of a section that each get their own style.
// ---------------------------------------------------------------------------

export type PartDef = {
  key: string;
  label: string;
  hint?: string;
  example?: string;
  /** "box": section and list, whose font is a default for what is inside (no bold, italic or alignment). */
  kind?: "box";
};

const LIST_NOTE_LABELS: Partial<Record<BuiltinSection, [string, string, string, string]>> = {
  chiefComplaint: ["Complaint", "Chest pain", "Duration / note", "2 days"],
  history: ["Condition", "Hypertension", "Since / note", "6 y"],
  onExamination: ["Finding", "Pallor", "Result", "absent"],
  investigations: ["Test", "HbA1c", "Result / note", "7.4 % (H)"],
  diagnosis: ["Diagnosis", "Essential hypertension", "Note", "suspected"],
  advice: ["Advice", "লবণ কম খাবেন", "Note", "daily"],
};

/** Parts of a section, in the order they print. Every section has a box and a title. */
export function sectionParts(s: Pick<BodySection, "kind"> & { builtin?: BuiltinSection }): PartDef[] {
  const box: PartDef = { key: "section", label: "Section", hint: "The box around the whole section. Its font, size and colour are the default for everything in it.", kind: "box" };
  const title: PartDef = { key: "title", label: "Title", hint: "The section heading" };
  const list: PartDef = { key: "list", label: "List", hint: "The list of items: indent and spacing around it, and the default font for the items.", kind: "box" };
  if (s.kind === "list") {
    return [
      box,
      title,
      list,
      { key: "entity", label: "Item", hint: "Each line of the section", example: "Low salt diet" },
      { key: "note", label: "Note", hint: "Text after the first comma or colon", example: "3 months" },
    ];
  }
  if (s.kind !== "builtin" || !s.builtin) return [box, title];
  // The image has its own controls (position, width) in the drawer.
  if (s.builtin === "signature") return [box, { ...title, label: "Label", hint: "Printed under the signature" }];
  if (s.builtin === "rx") {
    return [
      box,
      { ...title, hint: "℞ symbol or your own heading" },
      { ...list, hint: "The list of medicines: indent and spacing around it, and the default font for the medicines." },
      { key: "entity", label: "Medicine name", hint: "Form, brand and strength", example: "Tab. Amdocal 5 mg" },
      { key: "generic", label: "Generic name", example: "(Amlodipine)" },
      { key: "dose", label: "Schedule", hint: "Dose and how often", example: "1+0+1 · Once daily" },
      { key: "duration", label: "Duration", example: "30 days" },
      { key: "remarks", label: "Remarks", hint: "Instruction, e.g. after food", example: "খাবার পরে" },
    ];
  }
  if (s.builtin === "followUp") return [box, title, { key: "entity", label: "Date", example: "15/01/2027" }];
  const [entity, entityEx, note, noteEx] = LIST_NOTE_LABELS[s.builtin] ?? ["Item", "", "Note", ""];
  return [
    box,
    title,
    list,
    { key: "entity", label: entity, hint: "Each line of the section", example: entityEx },
    { key: "note", label: note, hint: "Text after the first comma or colon", example: noteEx },
  ];
}

/** A part as stored: shown, no width, only `style` changed from what it follows. */
function part(style: StyleOverride = {}): PartSetting {
  return { show: true, width: null, style };
}

/** Each section's own starting look, on top of the body-wide style. */
function defaultParts(kind: BodySection["kind"], builtin?: BuiltinSection): Record<string, PartSetting> {
  const parts: Record<string, PartSetting> = {};
  for (const d of sectionParts({ kind, builtin })) parts[d.key] = part();
  if (builtin === "rx") {
    parts.title = part({ font: "Georgia, serif", size: 18 });
    parts.entity = part({ bold: true });
    // Instructions share one row: schedule 40%, duration 20%, remarks 40%.
    parts.dose.width = len(40, "pct");
    parts.duration.width = len(20, "pct");
    parts.remarks.width = len(40, "pct");
  }
  if (builtin === "followUp") parts.entity = part({ bold: true });
  if (builtin === "signature") parts.image = part({ align: "right" });
  return parts;
}

export function defaultSectionStyle(kind: BodySection["kind"], builtin?: BuiltinSection): SectionStyle {
  return {
    parts: defaultParts(kind, builtin),
    marker: builtin === "rx" ? "number" : builtin === "followUp" ? "none" : "bullet",
    itemLayout: "stacked",
    itemSeparator: "; ",
    itemGap: len(builtin === "rx" ? 2.2 : 0.3),
    notePlacement: "same",
    noteSeparator: builtin === "onExamination" ? ": " : ", ",
    genericPlacement: "same",
    sigOrder: ["dose", "duration", "remarks"],
    emptyLines: 0,
    spaceBefore: len(builtin === "signature" ? 8 : 0),
    spaceAfter: len(3),
  };
}

const ZERO: Sides = { top: 0, right: 0, bottom: 0, left: 0, u: "mm" };

function band(cells: string[], columns: 1 | 2 | 3, widths: number[]): BandConfig {
  return {
    enabled: true,
    columns,
    widthUnit: "pct",
    widths,
    cells: [...cells, "", "", ""].slice(0, 3),
    minHeight: len(0),
    divider: true,
    dividerColor: "#0b5f4b",
  };
}

let seq = 0;
export function newId(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

export function builtinSection(builtin: BuiltinSection, column: 0 | 1): BodySection {
  return {
    id: `b-${builtin}`,
    kind: "builtin",
    builtin,
    title: BUILTIN_LABELS[builtin],
    show: true,
    column,
    style: defaultSectionStyle("builtin", builtin),
  };
}

export function customSection(kind: "text" | "space" | "list", column: 0 | 1): BodySection {
  const base = { title: "Notes", show: true, column, style: defaultSectionStyle(kind) };
  if (kind === "list") return { ...base, id: newId("lst"), kind };
  return kind === "text"
    ? { ...base, id: newId("txt"), kind, html: "" }
    : { ...base, id: newId("spc"), kind, height: len(20), ruled: false };
}

/** The standard profile: A5, two-column header, two-column body like the primary design. */
export function defaultConfig(): PrintProfileConfig {
  return {
    version: 5,
    page: {
      mode: "blank",
      paper: "A5",
      widthMm: 148,
      heightMm: 210,
      orientation: "portrait",
      margin: { top: 8, right: 8, bottom: 8, left: 8, u: "mm" },
      padding: { ...ZERO, top: 2, bottom: 2 },
      fontFamily: FONT_FAMILIES[0].value,
      fontSize: 10,
      fontUnit: "pt",
      accent: "#0b5f4b",
    },
    header: band(
      [
        '<p><strong><span style="font-size: 16pt; color: #0b5f4b">{{doctor.name}}</span></strong></p><p>{{doctor.qualification}}</p><p>BMDC Reg. {{doctor.bmdc}}</p>',
        '<p style="text-align: right"><strong>{{chamber.name}}</strong></p><p style="text-align: right">{{chamber.address}}</p><p style="text-align: right">{{chamber.phone}}</p>',
      ],
      2,
      [50, 50, 0],
    ),
    patient: {
      enabled: true,
      layout: "inline",
      gridColumns: 3,
      fields: (Object.keys(PATIENT_FIELD_LABELS) as PatientFieldKey[]).map(
        (key): PatientField => ({ key, label: PATIENT_FIELD_LABELS[key], show: DEFAULT_PATIENT_SHOWN.includes(key) }),
      ),
      divider: true,
      label: baseText({ color: "#333333" }),
      value: baseText({ bold: true }),
      barcode: {
        show: false,
        place: "right",
        width: len(34),
        height: len(9),
        showText: true,
        text: baseText({ size: 7, align: "center" }),
        margin: null,
        padding: null,
        border: null,
        background: "",
        radius: null,
      },
    },
    body: {
      columns: 2,
      split: len(38, "pct"),
      gap: len(4),
      divider: true,
      dividerColor: "#333333",
      showTitles: true,
      style: emptyBodyStyle(),
      sections: [
        builtinSection("chiefComplaint", 0),
        builtinSection("history", 0),
        builtinSection("onExamination", 0),
        builtinSection("investigations", 0),
        builtinSection("diagnosis", 0),
        builtinSection("rx", 1),
        builtinSection("advice", 1),
        builtinSection("followUp", 1),
        builtinSection("signature", 1),
      ],
    },
    footer: band(
      [
        "<p><strong>{{chamber.name}}</strong>, {{chamber.address}}</p><p>{{chamber.hours}}</p>",
        '<p style="text-align: right">{{doctor.name}}</p><p style="text-align: right">Verify: {{rx.verifyCode}}</p>',
      ],
      2,
      [65, 35, 0],
    ),
  };
}

/** Starting points offered when a profile is created. */
export const STARTERS: { key: string; label: string; hint: string; build: () => PrintProfileConfig }[] = [
  { key: "standard", label: "Standard A5", hint: "Two-column header and body, like the classic pad", build: defaultConfig },
  {
    key: "a4",
    label: "Standard A4",
    hint: "Same layout on A4, a little more room",
    build: () => {
      const c = defaultConfig();
      c.page.paper = "A4";
      c.page.margin = { top: 12, right: 12, bottom: 12, left: 12, u: "mm" };
      c.page.fontSize = 11;
      return c;
    },
  },
  {
    key: "pad",
    label: "Pre-printed pad",
    hint: "Your letterhead is already on the paper: header and footer space is kept blank",
    build: () => {
      const c = defaultConfig();
      c.page.mode = "pad";
      c.header.minHeight = len(32);
      c.footer.minHeight = len(18);
      return c;
    },
  },
  {
    key: "single",
    label: "One column",
    hint: "Everything in one column, ℞ first",
    build: () => {
      const c = defaultConfig();
      c.body.columns = 1;
      const order: BuiltinSection[] = ["rx", "diagnosis", "chiefComplaint", "onExamination", "investigations", "advice", "followUp", "history", "signature"];
      c.body.sections = order.map((b) => builtinSection(b, 0));
      return c;
    },
  },
];

/** The layout for a chamber with no print profile, on the chamber's paper. */
export function builtInConfig(paper?: string | null): PrintProfileConfig {
  const key = paper?.toLowerCase() === "a4" ? "a4" : "standard";
  return STARTERS.find((s) => s.key === key)!.build();
}

// ---------------------------------------------------------------------------
// Normalise stored configs (older versions or partial JSON) against the defaults.
// ---------------------------------------------------------------------------

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {});

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};
const str = (v: unknown, d: string) => (typeof v === "string" ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const oneOf = <T extends string | number>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const UNITS = ["mm", "px", "pct", "in"] as const;

/** A length: v2 stored plain numbers in mm, v3 stores `{ v, u }`. */
function normLen(v: unknown, d: Len, maxMm = 500): Len {
  if (typeof v === "number") return { v: num(v, d.v, 0, maxMm), u: "mm" };
  const o = obj(v);
  const u = oneOf<LenUnit>(o.u, UNITS, d.u);
  const max = u === "pct" ? 100 : u === "px" ? maxMm * 4 : u === "in" ? maxMm / 25.4 : maxMm;
  return { v: num(o.v, d.v, 0, max), u };
}

function normSides(v: unknown, d: Sides): Sides {
  const s = obj(v);
  const u = oneOf<LenUnit>(s.u, UNITS, "mm");
  const max = u === "px" ? 400 : u === "in" ? 4 : 100;
  return {
    top: num(s.top, d.top, 0, max),
    right: num(s.right, d.right, 0, max),
    bottom: num(s.bottom, d.bottom, 0, max),
    left: num(s.left, d.left, 0, max),
    u,
  };
}

const COLOR = /^#[0-9a-f]{3,8}$/i;

function normText(v: unknown, d: TextStyle): TextStyle {
  const t = obj(v);
  const sizeUnit = oneOf(t.sizeUnit, FONT_UNITS, d.sizeUnit);
  return {
    font: str(t.font, d.font),
    fontBn: str(t.fontBn, d.fontBn),
    size: t.size === null ? null : t.size === undefined ? d.size : num(t.size, d.size ?? 10, ...fontLimits(sizeUnit)),
    sizeUnit,
    bold: bool(t.bold, d.bold),
    italic: bool(t.italic, d.italic),
    underline: bool(t.underline, d.underline),
    uppercase: bool(t.uppercase, d.uppercase),
    color: typeof t.color === "string" && (t.color === "" || COLOR.test(t.color)) ? t.color : d.color,
    highlight: typeof t.highlight === "string" && (t.highlight === "" || COLOR.test(t.highlight)) ? t.highlight : d.highlight,
    align: oneOf(t.align, ["left", "center", "right"] as const, d.align),
  };
}

const LINES = ["solid", "dashed", "dotted", "double"] as const;
const BORDER_UNITS = ["px", "pt", "mm", "in"] as const;
/** px in one unit, to keep border widths between 0.1 and 8 px. */
const PX_PER: Record<(typeof BORDER_UNITS)[number], number> = { px: 1, pt: 4 / 3, mm: 96 / 25.4, in: 96 };
const colorOr = (v: unknown, d: string) => (typeof v === "string" && (v === "" || COLOR.test(v)) ? v : d);

function normBorder(v: unknown): BorderStyle | null {
  const b = obj(v);
  const out: BorderStyle = {
    top: bool(b.top, false),
    right: bool(b.right, false),
    bottom: bool(b.bottom, false),
    left: bool(b.left, false),
    line: oneOf(b.line, LINES, "solid"),
    wu: oneOf(b.wu, BORDER_UNITS, "px"),
    width: 0.75,
    color: colorOr(b.color, ""),
  };
  out.width = num(b.width, out.wu === "px" ? 0.75 : 0.75 / PX_PER[out.wu], 0.1 / PX_PER[out.wu], 8 / PX_PER[out.wu]);
  return out.top || out.right || out.bottom || out.left ? out : null;
}

const ZERO_SIDES: Sides = { top: 0, right: 0, bottom: 0, left: 0, u: "mm" };

/** Only the style fields that are stored, each checked. */
export function normOverride(v: unknown): StyleOverride {
  const o = obj(v);
  const base = baseElement();
  const text = normText(o, base);
  const out: Record<string, unknown> = {};
  for (const k of STYLE_KEYS) {
    if (o[k] === undefined) continue;
    if (k === "margin" || k === "padding") out[k] = o[k] === null ? null : normSides(o[k], ZERO_SIDES);
    else if (k === "border") out[k] = o[k] === null ? null : normBorder(o[k]);
    else if (k === "background") {
      // A colour that doesn't check out is left unset, so it follows the level below.
      if (colorOr(o[k], "x") !== "x") out[k] = o[k];
    }
    // Before inches came in, rounded corners were a plain number of mm.
    else if (k === "radius") out[k] = o[k] === null ? null : typeof o[k] === "number" ? (o[k] ? len(num(o[k], 0, 0, 20)) : null) : normLen(o[k], len(0), 20);
    else if (k === "color" || k === "highlight") {
      if (colorOr(o[k], "x") !== "x") out[k] = o[k];
    }
    else out[k] = text[k as keyof TextStyle];
  }
  return out as StyleOverride;
}

/**
 * A stored part. Up to v4 a part held its whole look; it now keeps only what differs
 * from what it follows, so the body-wide style reaches it.
 */
function normPart(v: unknown, d: PartSetting, follows: ElementStyle): PartSetting {
  const p = obj(v);
  const show = bool(p.show, d.show);
  const width = p.width ? normLen(p.width, len(0)) : d.width;
  if (v === undefined || p.style !== undefined) return { show, width, style: v === undefined ? d.style : normOverride(p.style) };
  const full: ElementStyle = { ...follows, ...normText(p, { ...follows, ...d.style }) };
  return { show, width, style: diffStyle(full, follows) };
}

function normStyle(v: unknown, d: SectionStyle, kind: Pick<BodySection, "kind"> & { builtin?: BuiltinSection }): SectionStyle {
  const s = obj(v);
  const parts: Record<string, PartSetting> = {};
  const stored = obj(s.parts);
  for (const k of Object.keys(d.parts)) {
    const fam = partFamily(kind, k);
    // Before v5 there was no body-wide style, so a part followed only its element's base.
    parts[k] = normPart(stored[k], d.parts[k], fam ? ELEMENT_BASE[fam] : baseElement());
  }
  // v4: "line under the title" was a switch; it is now the title's bottom border.
  if (s.titleRule === true && parts.title && parts.title.style.border === undefined) parts.title.style = { ...parts.title.style, ...TITLE_RULE };
  const order = Array.isArray(s.sigOrder) ? (s.sigOrder as unknown[]).filter((x): x is SigPart => x === "dose" || x === "duration" || x === "remarks") : [];
  const sigOrder = order.length === 3 && new Set(order).size === 3 ? order : d.sigOrder;
  return {
    parts,
    marker: oneOf(s.marker, ["bullet", "dash", "arrow", "number", "none"] as const, d.marker),
    itemLayout: oneOf(s.itemLayout, ["stacked", "inline"] as const, d.itemLayout),
    itemSeparator: str(s.itemSeparator, d.itemSeparator).slice(0, 12),
    itemGap: normLen(s.itemGap, d.itemGap, 30),
    notePlacement: oneOf(s.notePlacement, ["same", "below"] as const, d.notePlacement),
    noteSeparator: str(s.noteSeparator, d.noteSeparator).slice(0, 12),
    genericPlacement: oneOf(s.genericPlacement, ["same", "below"] as const, d.genericPlacement),
    sigOrder,
    emptyLines: num(s.emptyLines, d.emptyLines, 0, 20),
    spaceBefore: normLen(s.spaceBefore, d.spaceBefore, 50),
    spaceAfter: normLen(s.spaceAfter, d.spaceAfter, 50),
  };
}

const BUILTINS = Object.keys(BUILTIN_LABELS) as BuiltinSection[];

function normBarcode(v: unknown, d: BarcodeConfig): BarcodeConfig {
  const b = obj(v);
  const box = normOverride(b);
  return {
    show: bool(b.show, d.show),
    place: oneOf(b.place, ["right", "left", "above", "below"] as const, d.place),
    width: normLen(b.width, d.width, 200),
    height: normLen(b.height, d.height, 60),
    showText: bool(b.showText, d.showText),
    text: normText(b.text, d.text),
    margin: box.margin ?? null,
    padding: box.padding ?? null,
    border: box.border ?? null,
    background: box.background ?? "",
    radius: box.radius ?? null,
  };
}

function normSection(v: unknown): BodySection | null {
  const s = obj(v);
  if (typeof s.id !== "string" || !s.id) return null;
  const base = {
    id: s.id,
    title: str(s.title, ""),
    show: bool(s.show, true),
    column: (s.column === 1 ? 1 : 0) as 0 | 1,
  };
  if (s.kind === "builtin") {
    const builtin = oneOf<BuiltinSection>(s.builtin, BUILTINS, "advice");
    if (!BUILTINS.includes(s.builtin as BuiltinSection)) return null;
    return { ...base, kind: "builtin", builtin, style: normStyle(s.style, defaultSectionStyle("builtin", builtin), { kind: "builtin", builtin }) };
  }
  if (s.kind === "text") return { ...base, kind: "text", html: str(s.html, ""), style: normStyle(s.style, defaultSectionStyle("text"), { kind: "text" }) };
  if (s.kind === "list") return { ...base, kind: "list", style: normStyle(s.style, defaultSectionStyle("list"), { kind: "list" }) };
  if (s.kind === "space") {
    return {
      ...base,
      kind: "space",
      // v2 stored heightMm.
      height: normLen(s.height ?? s.heightMm, len(20), 300),
      ruled: bool(s.ruled, false),
      style: normStyle(s.style, defaultSectionStyle("space"), { kind: "space" }),
    };
  }
  return null;
}

function normBand(v: unknown, d: BandConfig): BandConfig {
  const b = obj(v);
  const widthUnit = oneOf<LenUnit>(b.widthUnit, UNITS, "pct");
  const widths = Array.isArray(b.widths) ? b.widths.map((w, i) => num(w, d.widths[i] ?? 0, 0, 2000)) : d.widths;
  const cells = Array.isArray(b.cells) ? b.cells.map(String) : d.cells;
  return {
    enabled: bool(b.enabled, d.enabled),
    columns: oneOf(b.columns, [1, 2, 3] as const, d.columns),
    widthUnit,
    widths: [...widths, 0, 0, 0].slice(0, 3),
    cells: [...cells, "", "", ""].slice(0, 3),
    // v2 stored minHeightMm.
    minHeight: normLen(b.minHeight ?? b.minHeightMm, d.minHeight, 150),
    divider: bool(b.divider, d.divider),
    dividerColor: typeof b.dividerColor === "string" && COLOR.test(b.dividerColor) ? b.dividerColor : d.dividerColor,
  };
}

const SIGNATURE_TOKEN = /\{\{\s*doctor\.signature\s*\}\}/;

/** Removes the signature field from a band cell, with its paragraph when nothing else is in it. */
function stripSignature(html: string): string {
  return html.replace(/<p\b[^>]*>(?:\s|&nbsp;)*\{\{\s*doctor\.signature\s*\}\}(?:\s|&nbsp;)*<\/p>/g, "").replace(new RegExp(SIGNATURE_TOKEN, "g"), "");
}

export function normalizeConfig(raw: unknown): PrintProfileConfig {
  const d = defaultConfig();
  const r = obj(raw);
  const p = obj(r.page);
  const pt = obj(r.patient);
  const bd = obj(r.body);

  // Patient fields: keep stored order and labels, add fields that didn't exist yet.
  const storedFields = (Array.isArray(pt.fields) ? pt.fields : [])
    .map(obj)
    .filter((f) => typeof f.key === "string" && f.key in PATIENT_FIELD_LABELS) as unknown as PatientField[];
  const seen = new Set(storedFields.map((f) => f.key));
  const fields = [
    ...storedFields.map((f) => ({ key: f.key, label: String(f.label || PATIENT_FIELD_LABELS[f.key]), show: !!f.show })),
    ...d.patient.fields.filter((f) => !seen.has(f.key)).map((f) => ({ ...f, show: false })),
  ];

  // Up to v3 the signature was a field in the footer; now it is a body section.
  const footer = normBand(r.footer, d.footer);
  let signatureMoved = false;
  if (num(r.version, 0) < 4) {
    signatureMoved = footer.enabled && footer.cells.slice(0, footer.columns).some((c) => SIGNATURE_TOKEN.test(c));
    footer.cells = footer.cells.map(stripSignature);
  }

  // Body sections: keep stored ones, add missing builtins (hidden, except a signature moved from the footer).
  const storedSections = Array.isArray(bd.sections)
    ? (bd.sections as unknown[]).map(normSection).filter((s): s is BodySection => !!s)
    : d.body.sections;
  const builtinsSeen = new Set(storedSections.flatMap((s) => (s.kind === "builtin" ? [s.builtin] : [])));
  const sections = [
    ...storedSections,
    ...d.body.sections.filter((s) => s.kind === "builtin" && !builtinsSeen.has(s.builtin)).map((s) => ({ ...s, show: signatureMoved && s.kind === "builtin" && s.builtin === "signature" })),
  ];

  // v2 stored the split as leftPct.
  const split = bd.split ? normLen(bd.split, d.body.split, 400) : len(num(bd.leftPct, 38, 20, 80), "pct");

  const fontUnit = oneOf(p.fontUnit, FONT_UNITS, "pt");
  const storedStyle = obj(bd.style);
  const bodyStyle = Object.fromEntries(ELEMENT_KEYS.map((k) => [k, normOverride(storedStyle[k])])) as BodyConfig["style"];

  return {
    version: 5,
    page: {
      mode: p.mode === "pad" ? "pad" : "blank",
      paper: oneOf(p.paper, ["A4", "A5", "Letter", "custom"] as const, d.page.paper),
      widthMm: num(p.widthMm, d.page.widthMm, 50, 500),
      heightMm: num(p.heightMm, d.page.heightMm, 50, 800),
      orientation: p.orientation === "landscape" ? "landscape" : "portrait",
      margin: normSides(p.margin, d.page.margin),
      padding: normSides(p.padding, d.page.padding),
      fontFamily: str(p.fontFamily, "") || d.page.fontFamily,
      // v2 stored fontSizePt.
      fontSize: num(p.fontSize ?? p.fontSizePt, d.page.fontSize, ...fontLimits(fontUnit, 5, 40)),
      fontUnit,
      accent: typeof p.accent === "string" && COLOR.test(p.accent) ? p.accent : d.page.accent,
    },
    header: normBand(r.header, d.header),
    patient: {
      enabled: bool(pt.enabled, true),
      layout: pt.layout === "grid" ? "grid" : "inline",
      gridColumns: oneOf(pt.gridColumns, [2, 3, 4] as const, 3),
      fields,
      divider: bool(pt.divider, true),
      label: normText(pt.label, d.patient.label),
      value: normText(pt.value, d.patient.value),
      barcode: normBarcode(pt.barcode, d.patient.barcode),
    },
    body: {
      columns: bd.columns === 1 ? 1 : 2,
      split,
      gap: normLen(bd.gap, d.body.gap, 40),
      divider: bool(bd.divider, true),
      dividerColor: typeof bd.dividerColor === "string" && COLOR.test(bd.dividerColor) ? bd.dividerColor : d.body.dividerColor,
      showTitles: bool(bd.showTitles, true),
      style: bodyStyle,
      sections,
    },
    footer,
    ...(typeof r.signature === "string" && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(r.signature) ? { signature: r.signature } : {}),
  };
}

/** Page size in mm after orientation. */
export function pageSizeMm(page: PrintProfileConfig["page"]): [number, number] {
  const [w, h] = page.paper === "custom" ? [page.widthMm, page.heightMm] : PAPER_MM[page.paper];
  return page.orientation === "landscape" ? [h, w] : [w, h];
}
