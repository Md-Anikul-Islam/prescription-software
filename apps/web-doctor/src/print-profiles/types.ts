/**
 * Print profile config, version 2 (FEATURE_PLAN §9.3).
 * Stored as JSON in `PrintProfile.config`. All lengths are millimetres unless
 * a field says otherwise. Header/footer/custom-section HTML comes from the
 * rich text editor and is sanitised before it renders.
 */

export type PaperSize = "A4" | "A5" | "Letter" | "custom";
export type Orientation = "portrait" | "landscape";

/** "blank": print everything. "pad": paper is pre-printed, so header and footer are not printed; their space is kept. */
export type PageMode = "blank" | "pad";

export type Sides = { top: number; right: number; bottom: number; left: number };

export type PageConfig = {
  mode: PageMode;
  paper: PaperSize;
  /** Used when paper is "custom". */
  widthMm: number;
  heightMm: number;
  orientation: Orientation;
  /** Distance from the paper edge to the printed area. */
  margin: Sides;
  /** Space inside the printed area, around header, patient strip, body and footer. */
  padding: Sides;
  fontFamily: string;
  fontSizePt: number;
  accent: string;
};

export type WidthUnit = "pct" | "mm";
export type ColumnCount = 1 | 2 | 3;

/** Header or footer. */
export type BandConfig = {
  enabled: boolean;
  columns: ColumnCount;
  widthUnit: WidthUnit;
  /** One width per column, in `widthUnit`. Percentages are normalised to 100 when rendered. */
  widths: number[];
  /** Rich text HTML per column (always 3 entries; extra columns are kept but hidden). */
  cells: string[];
  minHeightMm: number;
  divider: boolean;
  dividerColor: string;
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
  | "followUp";

export type BodySection =
  | { id: string; kind: "builtin"; builtin: BuiltinSection; title: string; show: boolean; column: 0 | 1 }
  /** Fixed rich text printed on every prescription, e.g. "Bring old reports". */
  | { id: string; kind: "text"; title: string; show: boolean; column: 0 | 1; html: string }
  /** Blank space with a title, for handwriting. */
  | { id: string; kind: "space"; title: string; show: boolean; column: 0 | 1; heightMm: number };

export type BodyConfig = {
  columns: 1 | 2;
  /** Left column width in percent when there are two columns (20–80). */
  leftPct: number;
  divider: boolean;
  showTitles: boolean;
  sections: BodySection[];
};

export type PrintProfileConfig = {
  version: 2;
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
