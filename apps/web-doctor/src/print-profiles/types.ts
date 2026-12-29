/**
 * Print profile config, version 5 (FEATURE_PLAN §9.3).
 * Stored as JSON in `PrintProfile.config`. Lengths carry their own unit
 * (mm, px or %). Header/footer/custom-section HTML comes from the rich text
 * editor and is sanitised before it renders. Older versions are upgraded by
 * `normalizeConfig`.
 */

export type PaperSize = "A4" | "A5" | "Letter" | "custom";
export type Orientation = "portrait" | "landscape";

/** "blank": print everything. "pad": paper is pre-printed, so header and footer are not printed; their space is kept. */
export type PageMode = "blank" | "pad";

/** Length units. % is relative to the page (or the column, for widths inside a section). */
export type LenUnit = "mm" | "px" | "pct" | "in";
export type Len = { v: number; u: LenUnit };

export type FontUnit = "pt" | "px" | "in";

/** Four sides that share one unit. */
export type Sides = { top: number; right: number; bottom: number; left: number; u: LenUnit };

export type PageConfig = {
  mode: PageMode;
  paper: PaperSize;
  /** Used when paper is "custom" (always mm: paper is sold in mm). */
  widthMm: number;
  heightMm: number;
  orientation: Orientation;
  /** Distance from the paper edge to the printed area. */
  margin: Sides;
  /** Space inside the printed area, around header, patient strip, body and footer. */
  padding: Sides;
  fontFamily: string;
  fontSize: number;
  fontUnit: FontUnit;
  accent: string;
};

export type ColumnCount = 1 | 2 | 3;

/** Header or footer. */
export type BandConfig = {
  enabled: boolean;
  columns: ColumnCount;
  widthUnit: LenUnit;
  /** One width per column, in `widthUnit`. Percentages are scaled to fill the row; 0 mm/px means "the rest". */
  widths: number[];
  /** Rich text HTML per column (always 3 entries; extra columns are kept but hidden). */
  cells: string[];
  minHeight: Len;
  divider: boolean;
  dividerColor: string;
};

/** Text look. `size: null` and empty `font`/`fontBn`/`color` follow the page defaults. */
export type TextStyle = {
  font: string;
  /** Font for Bangla letters; English letters keep `font`. */
  fontBn: string;
  size: number | null;
  sizeUnit: FontUnit;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  uppercase: boolean;
  color: string;
  /** Marker colour behind the text, like a highlighter pen. "" = none. */
  highlight: string;
  align: "left" | "center" | "right";
};

export type BorderLine = "solid" | "dashed" | "dotted" | "double";

export type BorderUnit = "px" | "pt" | "mm" | "in";

/** A border on some sides of an element. Empty colour = the text colour. */
export type BorderStyle = { top: boolean; right: boolean; bottom: boolean; left: boolean; line: BorderLine; width: number; wu: BorderUnit; color: string };

/** The box around an element. null / "" / 0 = the sheet's own spacing, no border, no background. */
export type BoxStyle = {
  margin: Sides | null;
  padding: Sides | null;
  border: BorderStyle | null;
  background: string;
  /** Rounded corners. null = square. */
  radius: Len | null;
};

/** Everything about how one element looks. */
export type ElementStyle = TextStyle & BoxStyle;

/**
 * Elements every section shares, styled once for the whole body
 * (`BodyConfig.style`) and changed per section where needed.
 * section: the box around the section (its font is the default inside it); list: the list of items.
 */
export type ElementKey = "section" | "title" | "list" | "entity" | "note";

/** Only what is changed; everything else comes from the level below. */
export type StyleOverride = Partial<ElementStyle>;

/** One printable part of a section as stored: shown or not, a width, and its own style changes. */
export type PartSetting = {
  show: boolean;
  /** Fixed width, so parts line up in columns. null = as wide as its text. */
  width: Len | null;
  style: StyleOverride;
};

/** One printable part of a section (title, medicine name, duration…), fully worked out for printing. */
export type PartStyle = ElementStyle & {
  show: boolean;
  width: Len | null;
};

export type PatientFieldKey =
  | "name"
  | "id"
  | "age"
  | "sex"
  | "dob"
  | "phone"
  | "weight"
  | "height"
  | "bloodGroup"
  | "address"
  | "date"
  | "serial";

export type PatientField = { key: PatientFieldKey; label: string; show: boolean };

/** Where the barcode stands in the patient section. */
export type BarcodePlace = "right" | "left" | "above" | "below";

/** The patient's number as a barcode, scanned to open the patient again. */
export type BarcodeConfig = BoxStyle & {
  show: boolean;
  place: BarcodePlace;
  width: Len;
  height: Len;
  /** The number under the bars. */
  showText: boolean;
  text: TextStyle;
};

export type PatientConfig = {
  enabled: boolean;
  /** "inline": one wrapping line. "grid": `gridColumns` per row. */
  layout: "inline" | "grid";
  gridColumns: 2 | 3 | 4;
  fields: PatientField[];
  divider: boolean;
  label: TextStyle;
  value: TextStyle;
  barcode: BarcodeConfig;
};

/** Sections that print data from the prescription. */
export type BuiltinSection =
  | "chiefComplaint"
  | "history"
  | "onExamination"
  | "investigations"
  | "diagnosis"
  | "rx"
  | "advice"
  | "followUp"
  /** Signature image (or a line to sign on) with its label under it. */
  | "signature";

export type ListMarker = "bullet" | "dash" | "arrow" | "number" | "none";

/** Medicine instruction parts, in print order. */
export type SigPart = "dose" | "duration" | "remarks";

/** How a section prints. Fields that don't apply to a section kind are ignored. */
export type SectionStyle = {
  /**
   * Keyed by part: section, title, list, entity, note (lists); section, title, list, entity, generic, dose,
   * duration, remarks (℞); section, title, image (signature). Each part follows `BodyConfig.style` for its
   * element and keeps only what this section changes.
   */
  parts: Record<string, PartSetting>;
  marker: ListMarker;
  /** "stacked": one item per line. "inline": items run on in one paragraph. */
  itemLayout: "stacked" | "inline";
  itemSeparator: string;
  itemGap: Len;
  /** Lists: where the note goes ("Chest pain, 2 days" → entity "Chest pain", note "2 days"). */
  notePlacement: "same" | "below";
  noteSeparator: string;
  /** ℞: generic name on the medicine line or on its own line. */
  genericPlacement: "same" | "below";
  /** ℞: schedule, duration and remarks share one row under each medicine, in this order (widths on their parts). */
  sigOrder: SigPart[];
  /** Lines to write on when the section has no data. 0 = leave the section out. */
  emptyLines: number;
  /** Signature: space above it. */
  spaceBefore: Len;
  spaceAfter: Len;
};

type SectionBase = { id: string; title: string; show: boolean; column: 0 | 1; style: SectionStyle };

export type BodySection =
  | (SectionBase & { kind: "builtin"; builtin: BuiltinSection })
  /** Fixed rich text printed on every prescription, e.g. "Bring old reports". */
  | (SectionBase & { kind: "text"; html: string })
  /** Blank space with a title, for handwriting. */
  | (SectionBase & { kind: "space"; height: Len; ruled: boolean })
  /**
   * The doctor's own list, filled on each prescription like Chief complaint:
   * items with an optional note. Items are saved on the prescription under
   * this section's id (`RxContentV2.custom[id]`).
   */
  | (SectionBase & { kind: "list" });

export type BodyConfig = {
  columns: 1 | 2;
  /** Left column width when there are two columns. % uses the slider (20–80). */
  split: Len;
  gap: Len;
  divider: boolean;
  dividerColor: string;
  showTitles: boolean;
  /** The look every section follows unless the section changes it. */
  style: Record<ElementKey, StyleOverride>;
  sections: BodySection[];
};

export type PrintProfileConfig = {
  version: 5;
  page: PageConfig;
  header: BandConfig;
  patient: PatientConfig;
  body: BodyConfig;
  footer: BandConfig;
  /** Signature image kept in this profile (set up by an admin). Wins over the one on the doctor's computer. */
  signature?: string;
};

export type PrintProfile = {
  id: string;
  chamberId: string;
  /** null: set by an admin for the whole chamber. */
  doctorId: string | null;
  name: string;
  isDefault: boolean;
  config: PrintProfileConfig;
  createdAt: string;
  updatedAt: string;
};
