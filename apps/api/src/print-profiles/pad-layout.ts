/**
 * Turns the old Page Setting (`User.padLayout`, PadLayoutV1) into a print
 * profile config (P-03). Pure rules, so they are tested without a database.
 *
 * The result is a partial version 5 config: the doctor app's `normalizeConfig`
 * fills in what is left out (section styles, hidden patient fields).
 */

type Loose = Record<string, unknown>;
const obj = (v: unknown): Loose => (v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {});

/** What the classic pad took from the chamber. */
export type PadChamber = { paperDefault?: string | null; padAccent?: string | null };

type Slot = { column: number; bind: string; text: string };

const HEADER: Slot[] = [
  { column: 0, bind: "prescriber.name", text: "" },
  { column: 0, bind: "prescriber.qualification", text: "" },
  { column: 0, bind: "prescriber.bmdc", text: "" },
  { column: 0, bind: "prescriber.phone", text: "" },
  { column: 1, bind: "chamber.name", text: "" },
  { column: 1, bind: "chamber.address", text: "" },
  { column: 1, bind: "rx.verifyCode", text: "" },
];
const FOOTER: Slot[] = [
  { column: 0, bind: "chamber.name", text: "" },
  { column: 0, bind: "chamber.address", text: "" },
  { column: 0, bind: "chamber.phone", text: "" },
  { column: 0, bind: "chamber.hours", text: "" },
  { column: 0, bind: "rx.id", text: "" },
  { column: 0, bind: "qr", text: "" },
  { column: 1, bind: "signature", text: "" },
];

/** Page Setting block → print profile section, with the classic pad's heading. */
const BLOCKS: Record<string, [builtin: string, title: string]> = {
  chiefComplaint: ["chiefComplaint", "Chief Complaint"],
  history: ["history", "History"],
  onExamination: ["onExamination", "On Examination"],
  diagnosis: ["diagnosis", "Diagnosis"],
  investigation: ["investigations", "Investigation"],
  advice: ["advice", "Advice"],
  followUp: ["followUp", "Follow-up"],
};
const LEFT = ["chiefComplaint", "history", "onExamination", "diagnosis", "investigation"];
const RIGHT = ["advice", "followUp"];

const PATIENT_FIELDS: [key: string, label: string][] = [
  ["name", "Name"],
  ["id", "Patient ID"],
  ["age", "Age"],
  ["sex", "Sex"],
  ["weight", "Weight"],
  ["date", "Date"],
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The visible slots; the classic pad's own when none were stored. */
function slotsOf(raw: unknown, fallback: Slot[]): Slot[] {
  if (!Array.isArray(raw) || !raw.length) return fallback;
  return raw
    .map(obj)
    .filter((s) => s.visible !== false)
    .map((s) => ({
      column: Number(s.column) === 2 ? 2 : Number(s.column) === 1 ? 1 : 0,
      bind: s.kind === "custom" ? "custom" : String(s.bind ?? ""),
      text: String(s.text ?? ""),
    }));
}

/** As the classic pad placed them: signature in the last column, QR in the middle of three, the rest on the left. */
function footerColumn(s: Slot, columns: 2 | 3): number {
  if (s.bind === "qr") return columns === 3 ? 1 : 0;
  if (s.bind === "signature") return columns - 1;
  if (columns === 3) return s.column === 1 ? 0 : s.column;
  return s.column > 1 ? 0 : s.column;
}

type Align = "left" | "center" | "right";

function slotHtml(s: Slot, align: Align, accent: string): string {
  const p = (html: string, a: Align = align) => `<p${a === "left" ? "" : ` style="text-align: ${a}"`}>${html}</p>`;
  const small = (html: string) => `<span style="font-size: 8pt">${html}</span>`;
  switch (s.bind) {
    case "custom":
      return s.text
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .map((l) => p(small(esc(l))))
        .join("");
    case "prescriber.name":
      return p("<strong>{{doctor.name}}</strong>");
    case "prescriber.qualification":
      return p("{{doctor.qualification}}");
    case "prescriber.bmdc":
      return p("BMDC Reg.: {{doctor.bmdc}}");
    case "prescriber.phone":
      return p("{{doctor.phone}}");
    case "chamber.name":
      return p(`<strong><span style="color: ${accent}">{{chamber.name}}</span></strong>`);
    case "chamber.address":
      return p(small("{{chamber.address}}"));
    case "chamber.phone":
      return p(small("{{chamber.phone}}"));
    case "chamber.hours":
      return p(small("{{chamber.hours}}"));
    case "rx.verifyCode":
      return p(small(`Verify authenticity: <strong>{{rx.verifyCode}}</strong>`));
    case "rx.id":
      return p(small("{{rx.id}}"));
    case "qr":
      return p("{{rx.qr}}");
    case "signature":
      return p("{{doctor.signature}}", "center") + p("____________________", "center") + p("Signature", "center") + p(small("{{doctor.name}}"), "center");
    default:
      return "";
  }
}

function band(raw: unknown, kind: "header" | "footer", accent: string) {
  const b = obj(raw);
  const columns: 2 | 3 = Number(b.columns) === 3 ? 3 : 2;
  const cells = ["", "", ""];
  for (const s of slotsOf(b.slots, kind === "header" ? HEADER : FOOTER)) {
    const col = kind === "footer" ? footerColumn(s, columns) : Math.min(columns - 1, s.column);
    const align: Align =
      kind === "header" ? (col === 0 ? "left" : col === columns - 1 ? "right" : "center") : columns === 3 && col > 0 ? "center" : "left";
    cells[col] += slotHtml(s, align, accent);
  }
  return {
    // Everything switched off: no band, so no empty strip with a line.
    enabled: cells.some(Boolean),
    columns,
    widthUnit: "pct",
    widths: columns === 3 ? [34, 33, 33] : [50, 50, 0],
    cells,
    divider: true,
    dividerColor: kind === "header" ? "#122018" : "#c9d5cf",
  };
}

/** Each block once: the stored columns first, then the ones they don't name, on the right. */
function blocks(body: Loose): [left: string[], right: string[]] {
  const pick = (raw: unknown, fallback: string[]) => {
    const ids = Array.isArray(raw) ? [...new Set(raw.map(String))].filter((id) => Object.hasOwn(BLOCKS, id)) : [];
    return ids.length ? ids : fallback;
  };
  const left = pick(body.leftBlocks, LEFT);
  const right = pick(body.rightBlocks, RIGHT).filter((id) => !left.includes(id));
  return [left, [...right, ...Object.keys(BLOCKS).filter((id) => !left.includes(id) && !right.includes(id))]];
}

export function profileFromPadLayout(padLayout: unknown, chamber: PadChamber) {
  const o = obj(padLayout);
  const body = obj(o.body);
  const fields = obj(obj(o.patientStrip).fields);
  const accent = /^#[0-9a-f]{3,8}$/i.test(chamber.padAccent ?? "") ? chamber.padAccent! : "#0b5f4b";
  const a4 = chamber.paperDefault?.toLowerCase() === "a4";
  const side = a4 ? 12 : 8;
  const ratio = Number(body.leftRatio);
  const [left, right] = blocks(body);
  const section = (builtin: string, title: string, column: 0 | 1) => ({ id: `b-${builtin}`, kind: "builtin", builtin, title, show: true, column });

  return {
    version: 5,
    page: {
      mode: "blank",
      paper: a4 ? "A4" : "A5",
      orientation: "portrait",
      margin: { top: side, right: side, bottom: side, left: side, u: "mm" },
      // The classic pad's 12.5 px and 11.5 px.
      fontSize: a4 ? 12.5 : 11.5,
      fontUnit: "px",
      accent,
    },
    header: band(o.header, "header", accent),
    patient: {
      enabled: PATIENT_FIELDS.some(([key]) => fields[key] !== false),
      layout: "inline",
      fields: PATIENT_FIELDS.map(([key, label]) => ({ key, label, show: fields[key] !== false })),
    },
    body: {
      columns: 2,
      split: { v: Math.round(Math.min(0.45, Math.max(0.25, ratio || 0.34)) * 100), u: "pct" },
      sections: [
        ...left.map((id) => section(...BLOCKS[id], 0)),
        section("rx", "℞", 1),
        ...right.map((id) => section(...BLOCKS[id], 1)),
        // The classic signature is a footer field.
        { ...section("signature", "Signature", 1), show: false },
      ],
    },
    footer: band(o.footer, "footer", accent),
  };
}
