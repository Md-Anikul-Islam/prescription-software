import type {
  BandConfig,
  BodySection,
  BuiltinSection,
  PatientField,
  PatientFieldKey,
  PrintProfileConfig,
  Sides,
} from "./types";

export const PAPER_MM: Record<Exclude<import("./types").PaperSize, "custom">, [number, number]> = {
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

export const BUILTIN_LABELS: Record<BuiltinSection, string> = {
  chiefComplaint: "Chief complaints",
  history: "History",
  onExamination: "On examination",
  investigations: "Investigations",
  diagnosis: "Diagnosis",
  rx: "℞",
  advice: "Advice",
  followUp: "Follow-up",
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
];

const ZERO: Sides = { top: 0, right: 0, bottom: 0, left: 0 };

function band(cells: string[], columns: 1 | 2 | 3, widths: number[]): BandConfig {
  return {
    enabled: true,
    columns,
    widthUnit: "pct",
    widths,
    cells: [...cells, "", "", ""].slice(0, 3),
    minHeightMm: 0,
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
  return { id: `b-${builtin}`, kind: "builtin", builtin, title: BUILTIN_LABELS[builtin], show: true, column };
}

/** A starting profile: A5, two-column header, two-column body like the primary design. */
export function defaultConfig(): PrintProfileConfig {
  return {
    version: 2,
    page: {
      mode: "blank",
      paper: "A5",
      widthMm: 148,
      heightMm: 210,
      orientation: "portrait",
      margin: { top: 8, right: 8, bottom: 8, left: 8 },
      padding: { ...ZERO, top: 2, bottom: 2 },
      fontFamily: FONT_FAMILIES[0].value,
      fontSizePt: 10,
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
    },
    body: {
      columns: 2,
      leftPct: 38,
      divider: true,
      showTitles: true,
      sections: [
        builtinSection("chiefComplaint", 0),
        builtinSection("history", 0),
        builtinSection("onExamination", 0),
        builtinSection("investigations", 0),
        builtinSection("diagnosis", 0),
        builtinSection("rx", 1),
        builtinSection("advice", 1),
        builtinSection("followUp", 1),
      ],
    },
    footer: band(
      [
        "<p><strong>{{chamber.name}}</strong>, {{chamber.address}}</p><p>{{chamber.hours}}</p>",
        '<p style="text-align: right">{{doctor.signature}}</p><p style="text-align: right">{{doctor.name}}</p><p style="text-align: right">Verify: {{rx.verifyCode}}</p>',
      ],
      2,
      [65, 35, 0],
    ),
  };
}

// ---------------------------------------------------------------------------
// Normalise stored configs (older or partial JSON) against the defaults.
// ---------------------------------------------------------------------------

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

function sides(v: unknown, d: Sides): Sides {
  const s = (v ?? {}) as Partial<Sides>;
  return {
    top: num(s.top, d.top, 0, 100),
    right: num(s.right, d.right, 0, 100),
    bottom: num(s.bottom, d.bottom, 0, 100),
    left: num(s.left, d.left, 0, 100),
  };
}

function normBand(v: unknown, d: BandConfig): BandConfig {
  const b = (v ?? {}) as Partial<BandConfig>;
  const columns = ([1, 2, 3] as const).includes(b.columns as 1) ? (b.columns as 1 | 2 | 3) : d.columns;
  const widths = Array.isArray(b.widths) ? b.widths.map((w, i) => num(w, d.widths[i] ?? 0, 0, 1000)) : d.widths;
  const cells = Array.isArray(b.cells) ? b.cells.map(String) : d.cells;
  return {
    enabled: b.enabled ?? d.enabled,
    columns,
    widthUnit: b.widthUnit === "mm" ? "mm" : "pct",
    widths: [...widths, 0, 0, 0].slice(0, 3),
    cells: [...cells, "", "", ""].slice(0, 3),
    minHeightMm: num(b.minHeightMm, d.minHeightMm, 0, 150),
    divider: b.divider ?? d.divider,
    dividerColor: typeof b.dividerColor === "string" ? b.dividerColor : d.dividerColor,
  };
}

export function normalizeConfig(raw: unknown): PrintProfileConfig {
  const d = defaultConfig();
  const r = (raw ?? {}) as Partial<PrintProfileConfig>;
  const p = (r.page ?? {}) as Partial<PrintProfileConfig["page"]>;
  const pt = (r.patient ?? {}) as Partial<PrintProfileConfig["patient"]>;
  const bd = (r.body ?? {}) as Partial<PrintProfileConfig["body"]>;

  // Patient fields: keep stored order and labels, add fields that didn't exist yet.
  const storedFields = Array.isArray(pt.fields) ? pt.fields.filter((f) => f && f.key in PATIENT_FIELD_LABELS) : [];
  const seen = new Set(storedFields.map((f) => f.key));
  const fields = [
    ...storedFields.map((f) => ({ key: f.key, label: String(f.label || PATIENT_FIELD_LABELS[f.key]), show: !!f.show })),
    ...d.patient.fields.filter((f) => !seen.has(f.key)).map((f) => ({ ...f, show: false })),
  ];

  // Body sections: keep stored ones, add missing builtins (hidden).
  const storedSections = Array.isArray(bd.sections) ? (bd.sections as BodySection[]).filter((s) => s && s.id) : d.body.sections;
  const builtinsSeen = new Set(storedSections.filter((s) => s.kind === "builtin").map((s) => (s as { builtin: string }).builtin));
  const sections = [
    ...storedSections,
    ...d.body.sections.filter((s) => s.kind === "builtin" && !builtinsSeen.has(s.builtin)).map((s) => ({ ...s, show: false })),
  ];

  return {
    version: 2,
    page: {
      mode: p.mode === "pad" ? "pad" : "blank",
      paper: (["A4", "A5", "Letter", "custom"] as const).includes(p.paper as "A4") ? (p.paper as "A4") : d.page.paper,
      widthMm: num(p.widthMm, d.page.widthMm, 50, 500),
      heightMm: num(p.heightMm, d.page.heightMm, 50, 800),
      orientation: p.orientation === "landscape" ? "landscape" : "portrait",
      margin: sides(p.margin, d.page.margin),
      padding: sides(p.padding, d.page.padding),
      fontFamily: typeof p.fontFamily === "string" && p.fontFamily ? p.fontFamily : d.page.fontFamily,
      fontSizePt: num(p.fontSizePt, d.page.fontSizePt, 6, 20),
      accent: typeof p.accent === "string" ? p.accent : d.page.accent,
    },
    header: normBand(r.header, d.header),
    patient: {
      enabled: pt.enabled ?? true,
      layout: pt.layout === "grid" ? "grid" : "inline",
      gridColumns: ([2, 3, 4] as const).includes(pt.gridColumns as 2) ? (pt.gridColumns as 2) : 3,
      fields,
      divider: pt.divider ?? true,
    },
    body: {
      columns: bd.columns === 1 ? 1 : 2,
      leftPct: num(bd.leftPct, d.body.leftPct, 20, 80),
      divider: bd.divider ?? true,
      showTitles: bd.showTitles ?? true,
      sections,
    },
    footer: normBand(r.footer, d.footer),
  };
}

/** Page size in mm after orientation. */
export function pageSizeMm(page: PrintProfileConfig["page"]): [number, number] {
  const [w, h] = page.paper === "custom" ? [page.widthMm, page.heightMm] : PAPER_MM[page.paper];
  return page.orientation === "landscape" ? [h, w] : [w, h];
}
