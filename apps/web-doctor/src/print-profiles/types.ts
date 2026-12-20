/**
 * Print profile config, version 4 (FEATURE_PLAN §9.3).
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
export type LenUnit = "mm" | "px" | "pct";
export type Len = { v: number; u: LenUnit };

export type FontUnit = "pt" | "px";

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

/** Text look. `size: null` and empty `font`/`color` follow the page defaults. */
export type TextStyle = {
  font: string;
  size: number | null;
  sizeUnit: FontUnit;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  uppercase: boolean;
  color: string;
  align: "left" | "center" | "right";
};

/** One printable part of a section (title, medicine name, duration…). */
export type PartStyle = TextStyle & {
  show: boolean;
  /** Fixed width, so parts line up in columns. null = as wide as its text. */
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

export type PatientConfig = {
  enabled: boolean;
  /** "inline": one wrapping line. "grid": `gridColumns` per row. */
  layout: "inline" | "grid";
  gridColumns: 2 | 3 | 4;
  fields: PatientField[];
  divider: boolean;
  label: TextStyle;
  value: TextStyle;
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
  /** Keyed by part: title, entity, note (lists); title, entity, generic, dose, duration, remarks (℞); title, image (signature). */
  parts: Record<string, PartStyle>;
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
  /** ℞: instruction parts on one line ("flow") or in aligned columns. */
  sigLayout: "flow" | "columns";
  sigOrder: SigPart[];
  sigSeparator: string;
  /** ℞ flow layout: remarks on the instruction line instead of below it. */
  remarksSameLine: boolean;
  /** Lines to write on when the section has no data. 0 = leave the section out. */
  emptyLines: number;
  titleRule: boolean;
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
  | (SectionBase & { kind: "space"; height: Len; ruled: boolean });

export type BodyConfig = {
  columns: 1 | 2;
  /** Left column width when there are two columns. % uses the slider (20–80). */
  split: Len;
  gap: Len;
  divider: boolean;
  dividerColor: string;
  showTitles: boolean;
  sections: BodySection[];
};

export type PrintProfileConfig = {
  version: 4;
  page: PageConfig;
  header: BandConfig;
  patient: PatientConfig;
  body: BodyConfig;
  footer: BandConfig;
};

export type PrintProfile = {
  id: string;
  chamberId: string;
  doctorId: string | null;
  name: string;
  isDefault: boolean;
  config: PrintProfileConfig;
  createdAt: string;
  updatedAt: string;
};
