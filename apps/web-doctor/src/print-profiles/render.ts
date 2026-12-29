/**
 * Print profile renderer. The live preview and the printed page both call
 * `renderSheet`, so the preview is what prints (FEATURE_PLAN goal 5).
 * Output is an HTML string plus scoped CSS (`.pp-sheet …`).
 */

import DOMPurify from "dompurify";
import { teethCross, teethParts } from "../editor/sections/specialties/dentistry/teeth";
import { DIAGRAMS } from "../editor/sections/specialties/diagrams";
import { markedSvg, type Figure } from "../editor/sections/specialties/pictures/pictures";
import { ONCOLOGY_TREATMENT } from "../editor/sections/treatmentPlan/format";
import { paint, type Seg } from "../editor/sections/shared/highlight";
import type { buildPayload } from "../lib/padPrint";
import { BANGLA_FONTS_URL, pageSizeMm } from "./defaults";
import { barcodeSvg } from "./barcode";
import { qrSvg } from "./qr";
import { resolveParts } from "./style";
import type {
  BandConfig,
  BodySection,
  BoxStyle,
  BuiltinSection,
  Len,
  LenUnit,
  ListMarker,
  PartStyle,
  PatientFieldKey,
  PrintProfileConfig,
  SectionStyle,
  Sides,
  SigPart,
  TextStyle,
} from "./types";
import { lenCss, lenMm, sidesMm } from "./units";

export type SheetData = ReturnType<typeof buildPayload>;

/** A certificate: its title and text (HTML from the editor, cleaned here). */
export type CertificateBody = { title: string; html: string };

export type RenderOptions = {
  /** Printed on the profile's letterhead in place of the patient row and the prescription. */
  certificate?: CertificateBody;
  /** Preview shows pre-printed header/footer faintly and placeholders for empty sections; print does not. */
  preview?: boolean;
  /** Preview only: outline this section (the one open in the editor). */
  highlightId?: string;
  /** Preview only: leave empty sections out, as print does (the prescription editor's preview). */
  noPlaceholders?: boolean;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function dmy(iso: unknown): string {
  const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso ?? "");
}

function lines(text: unknown): string[] {
  return String(text ?? "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Sanitise editor HTML: inline styles and images are allowed, scripts and handlers are not. */
export function sanitize(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "script", "iframe", "form", "input", "button"],
    FORBID_ATTR: ["onerror", "onload", "onclick"],
  });
}

function tokenValues(d: SheetData): Record<string, string> {
  const img = (src: string, cls: string) => (src ? `<img class="${cls}" src="${esc(src)}" alt="">` : "");
  return {
    "doctor.name": esc(d.prescriber.name),
    "doctor.qualification": esc(d.prescriber.qualification),
    "doctor.bmdc": esc(d.prescriber.bmdc),
    "doctor.phone": esc(d.prescriber.phone),
    "doctor.signature": img(d.prescriber.signatureDataUrl, "pp-signature"),
    "chamber.name": esc(d.chamber.name),
    "chamber.address": esc(d.chamber.address),
    "chamber.phone": esc(d.chamber.phone),
    "chamber.hours": esc(d.chamber.hours),
    "chamber.logo": img(d.chamber.logoUrl, "pp-logo"),
    "rx.date": esc(dmy(d.rx.authoredOn)),
    "rx.verifyCode": esc(d.rx.verifyCode),
    "rx.id": esc(d.rx.id),
  };
}

/** Sanitises rich text, then fills `{{field}}` tokens with escaped values. */
export function fillRichText(html: string, d: SheetData): string {
  const values = tokenValues(d);
  return sanitize(html).replace(/\{\{\s*([a-zA-Z.]+)\s*\}\}/g, (all, key: string) =>
    // Drawn only where it is used; before the prescription is saved there is no code yet.
    key === "rx.qr" ? qrSvg(d.rx.qrPayload) : values[key] ?? all,
  );
}

const COLOR = /^#[0-9a-f]{3,8}$/i;
const cssFont = (f: string) => f.replace(/["<>;{}]/g, (c) => (c === '"' ? "'" : ""));

const GENERIC = /^(sans-serif|serif|monospace|cursive|system-ui)$/;

/** A font list with the Bangla font right after the English one, so Bangla letters use it. */
export function fontStack(latin: string, bn: string): string {
  if (!bn) return latin;
  const fams = latin.split(",").map((x) => x.trim()).filter(Boolean);
  if (!fams.length || GENERIC.test(fams[0])) return [bn, ...fams].join(", ");
  return [fams[0], bn, ...fams.slice(1)].join(", ");
}

type TextOpts = {
  align?: boolean;
  /** Section and list boxes: only font, size and colour, which everything inside inherits. */
  cascade?: boolean;
  /** The English font in effect here, used when only a Bangla font is chosen. */
  inheritFont?: string;
};

/** Inline CSS for a text style. Unset values inherit from the section, then the page. */
export function textCss(t: TextStyle, opts: TextOpts = {}): string {
  const out: string[] = [];
  if (t.font || t.fontBn) out.push(`font-family:${cssFont(fontStack(t.font || opts.inheritFont || "sans-serif", t.fontBn))}`);
  if (t.size) out.push(`font-size:${t.size}${t.sizeUnit}`);
  if (opts.cascade) {
    if (t.color && COLOR.test(t.color)) out.push(`color:${t.color}`);
    return out.join(";");
  }
  out.push(`font-weight:${t.bold ? 700 : 400}`);
  out.push(`font-style:${t.italic ? "italic" : "normal"}`);
  if (t.underline) out.push("text-decoration:underline");
  if (t.uppercase) out.push("text-transform:uppercase");
  if (t.color && COLOR.test(t.color)) out.push(`color:${t.color}`);
  if (opts.align && t.align !== "left") out.push(`text-align:${t.align}`);
  return out.join(";");
}

const sideLen = (v: number, u: Sides["u"]) => (v === 0 ? "0" : `${Number(v.toFixed(2))}${u === "pct" ? "%" : u}`);
const sidesCss = (x: Sides) => [x.top, x.right, x.bottom, x.left].map((v) => sideLen(v, x.u)).join(" ");
const BORDER_LINES = new Set(["solid", "dashed", "dotted", "double"]);

/** Inline CSS for margin, padding, border, background and rounded corners. Unset = the sheet's own. */
export function boxCss(b: BoxStyle, add: { top?: number; bottom?: number } = {}): string {
  const out: string[] = [];
  if (b.margin) out.push(`margin:${sidesCss(b.margin)}`);
  if (add.bottom) out.push(`margin-bottom:${b.margin ? `calc(${sideLen(b.margin.bottom, b.margin.u)} + ${add.bottom.toFixed(2)}mm)` : `${add.bottom.toFixed(2)}mm`}`);
  if (b.padding) out.push(`padding:${sidesCss(b.padding)}`);
  if (add.top) out.push(`padding-top:${b.padding ? `calc(${sideLen(b.padding.top, b.padding.u)} + ${add.top.toFixed(2)}mm)` : `${add.top.toFixed(2)}mm`}`);
  const br = b.border;
  if (br && BORDER_LINES.has(br.line)) {
    const line = `${br.width}${br.wu} ${br.line} ${COLOR.test(br.color) ? br.color : "currentColor"}`;
    for (const side of ["top", "right", "bottom", "left"] as const) if (br[side]) out.push(`border-${side}:${line}`);
  }
  if (b.background && COLOR.test(b.background)) out.push(`background:${b.background}`);
  if (b.radius && b.radius.v > 0) out.push(`border-radius:${lenCss(b.radius)}`);
  return out.join(";");
}

const join = (...css: string[]) => css.filter(Boolean).join(";");

/** Text with the style's highlighter colour behind it (only the text, not the whole box). */
const mark = (t: TextStyle | undefined, html: string) =>
  t?.highlight && COLOR.test(t.highlight) && html ? `<span class="pp-hl" style="background-color:${t.highlight}">${html}</span>` : html;

function partCss(p: PartStyle, opts: TextOpts = {}): string {
  const w = p.width && p.width.v > 0 ? `display:inline-block;vertical-align:top;width:${lenCss(p.width)}` : "";
  return join(textCss(p, opts), boxCss(p), w);
}

/** A section's parts, worked out, plus the English font in effect inside it. */
type Ctx = { p: Record<string, PartStyle>; font: string; pageH: number };

function gridColumns(widths: number[], unit: LenUnit, count: number): string {
  const w = widths.slice(0, count).map((x) => (x > 0 ? x : 0));
  if (unit !== "pct") return w.map((x) => (x > 0 ? `${x}${unit}` : "minmax(0, 1fr)")).join(" ");
  // Percentages become proportions (fr), so the gaps between columns never push past the page edge.
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) return `repeat(${count}, minmax(0, 1fr))`;
  return w.map((x) => `minmax(0, ${((x / sum) * 100).toFixed(3)}fr)`).join(" ");
}

/** "Chest pain, 2 days" → ["Chest pain", "2 days"]; "Pallor: absent" → ["Pallor", "absent"]. */
export function splitNote(line: string): [string, string] {
  const m = line.match(/^(.+?)(?:\s*[:,]\s+|\s+[–—-]\s+)(.+)$/);
  return m ? [m[1], m[2]] : [line, ""];
}

const MARKER_CSS: Record<ListMarker, string> = {
  bullet: "disc",
  dash: "'– '",
  arrow: "'➤ '",
  number: "decimal",
  none: "none",
};
const MARKER_TEXT: Record<ListMarker, (i: number) => string> = {
  bullet: () => "• ",
  dash: () => "– ",
  arrow: () => "➤ ",
  number: (i) => `${i + 1}. `,
  none: () => "",
};

/** Items as a list (one per line) or run on in one paragraph. */
function renderItems(items: string[], st: SectionStyle, c: Ctx, cls = ""): string {
  if (!items.length) return "";
  const list = c.p.list;
  const listCss = list ? join(textCss(list, { cascade: true, inheritFont: c.font }), boxCss(list)) : "";
  if (st.itemLayout === "inline") {
    const sep = `<span class="pp-sep">${esc(st.itemSeparator)}</span>`;
    return `<p class="pp-runon ${cls}" data-part="list" style="${listCss}">${items.map((h, i) => `<span class="pp-item">${esc(MARKER_TEXT[st.marker](i))}${h}</span>`).join(sep)}</p>`;
  }
  const tag = st.marker === "number" ? "ol" : "ul";
  const gap = `${lenMm(st.itemGap, c.pageH).toFixed(2)}mm`;
  const style = join(`list-style-type:${MARKER_CSS[st.marker]}`, st.marker === "none" ? "padding-left:0" : "", listCss);
  return `<${tag} class="pp-list ${cls}" data-part="list" style="${style}">${items.map((h) => `<li style="margin-bottom:${gap}">${h}</li>`).join("")}</${tag}>`;
}

const span = (cls: string, css: string, html: string, part?: string) => `<span class="${cls}"${part ? ` data-part="${part}"` : ""} style="${css}">${html}</span>`;

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

/** Letterhead lines about the prescription itself (verify code, QR): a certificate has none. */
const RX_ONLY = /<p[^>]*>(?:(?!<\/p>)[\s\S])*\{\{\s*rx\.(?:verifyCode|qr|id)\s*\}\}[\s\S]*?<\/p>/g;

function renderBand(kind: "header" | "footer", b: BandConfig, d: SheetData, cfg: PrintProfileConfig, opts: RenderOptions) {
  if (!b.enabled) return "";
  const [, h] = pageSizeMm(cfg.page);
  const prePrinted = cfg.page.mode === "pad";
  const cls = `pp-band pp-${kind}${prePrinted ? (opts.preview ? " is-preprinted" : " is-reserved") : ""}`;
  const minH = lenMm(b.minHeight, h);
  const style = [
    `grid-template-columns:${gridColumns(b.widths, b.widthUnit, b.columns)}`,
    // On a pre-printed pad the space set is exact: text that isn't printed must not push the prescription down.
    minH ? `${prePrinted ? "height" : "min-height"}:${minH.toFixed(2)}mm` : "",
    b.divider ? `border-${kind === "header" ? "bottom" : "top"}:1.5px solid ${COLOR.test(b.dividerColor) ? b.dividerColor : "#333"}` : "",
  ]
    .filter(Boolean)
    .join(";");
  const cells = b.cells
    .slice(0, b.columns)
    .map((html) => `<div class="pp-cell pp-rich">${fillRichText(opts.certificate ? html.replace(RX_ONLY, "") : html, d)}</div>`)
    .join("");
  return `<div class="${cls}" style="${style}">${cells}</div>`;
}

function patientValue(key: PatientFieldKey, d: SheetData): string {
  const p = d.patient;
  switch (key) {
    case "name":
      return p.name;
    case "id":
      return p.displayId;
    case "age":
      return p.ageYears != null && p.ageYears !== "" ? `${p.ageYears} Y` : "";
    case "sex":
      return p.sex ? p.sex[0].toUpperCase() : "";
    case "dob":
      return dmy(p.dob);
    case "phone":
      return p.phone;
    case "weight":
      return p.weightKg != null && p.weightKg !== "" ? `${p.weightKg} kg` : "";
    case "height":
      return p.heightCm != null && p.heightCm !== "" ? `${p.heightCm} cm` : "";
    case "bloodGroup":
      return p.bloodGroup ?? "";
    case "address":
      return p.address;
    case "date":
      return dmy(d.rx.authoredOn);
    case "serial":
      return d.visit.serial;
  }
}

function renderPatient(cfg: PrintProfileConfig, d: SheetData) {
  const pt = cfg.patient;
  if (!pt.enabled) return "";
  const labelCss = textCss(pt.label, { inheritFont: cfg.page.fontFamily });
  const valueCss = textCss(pt.value, { inheritFont: cfg.page.fontFamily });
  const items = pt.fields
    .filter((f) => f.show)
    .map((f) => {
      const v = patientValue(f.key, d);
      // An empty value prints as a line to write on.
      const value = v ? span("pp-pvalue", valueCss, mark(pt.value, esc(v))) : `<span class="pp-blank"></span>`;
      return `<span class="pp-pfield">${span("pp-plabel", labelCss, mark(pt.label, `${esc(f.label)}:`))} ${value}</span>`;
    })
    .join("");
  const code = renderBarcode(cfg, d);
  if (!items && !code) return "";
  const style = pt.layout === "grid" ? `grid-template-columns:repeat(${pt.gridColumns},minmax(0,1fr))` : "";
  const line = pt.divider ? " has-divider" : "";
  if (!code) return `<div class="pp-patient is-${pt.layout}${line}" style="${style}">${items}</div>`;
  return `<div class="pp-patient-box is-${pt.barcode.place}${line}"><div class="pp-patient is-${pt.layout}" style="${style}">${items}</div>${code}</div>`;
}

/** The patient's number as a barcode. A patient registered offline has no number yet, so nothing prints. */
function renderBarcode(cfg: PrintProfileConfig, d: SheetData): string {
  const b = cfg.patient.barcode;
  const svg = b.show ? barcodeSvg(d.patient.code) : "";
  if (!svg) return "";
  const [w, h] = pageSizeMm(cfg.page);
  const text = b.showText ? `<div style="${textCss(b.text, { align: true, inheritFont: cfg.page.fontFamily })}">${mark(b.text, esc(d.patient.code))}</div>` : "";
  return `<div class="pp-barcode" data-part="barcode" style="${boxCss(b)}"><div style="width:${lenMm(b.width, w).toFixed(2)}mm"><div style="height:${lenMm(b.height, h).toFixed(2)}mm">${svg}</div>${text}</div></div>`;
}

/** Escaped text, with a tooth selection drawn as the quadrant cross. */
function escTeeth(s: string): string {
  return teethParts(s)
    .map((p) => {
      if (typeof p === "string") return esc(p);
      const c = teethCross(p);
      return `<span class="pp-teeth"><span>${c.UR}</span><span>${c.UL}</span><span>${c.LR}</span><span>${c.LL}</span></span>`;
    })
    .join("");
}

/** A picture of the Pictures tab: its title and note, and the numbered marks in words. */
function pictureFigure({ id, mm, note, marks }: Figure): string {
  const words = (marks ?? []).flatMap((m, i) => (m.text ? [`<li value="${i + 1}">${esc(m.text)}</li>`] : []));
  return (
    `<figure class="is-picture" style="--pp-mm:${mm}mm">${markedSvg(id, marks, mm)}` +
    `<figcaption>${esc(DIAGRAMS[id].title)}${note ? `: ${esc(note)}` : ""}${words.length ? `<ol>${words.join("")}</ol>` : ""}</figcaption></figure>`
  );
}

/** Diagrams the doctor chose, in rows under the findings. */
function renderDiagrams(d: SheetData): string {
  const figs = d.rx.diagrams.filter((f) => f.id in DIAGRAMS).map((f) => (f.mm ? pictureFigure(f) : diagram(f.id)));
  return figs.length ? `<div class="pp-diagrams">${figs.join("")}</div>` : "";
}
const diagram = (id: Figure["id"]) => `<figure class="${DIAGRAMS[id].wide ? "is-wide" : ""}">${DIAGRAMS[id].svg}<figcaption>${esc(DIAGRAMS[id].title)}</figcaption></figure>`;

/** Text with its highlighted stretches coloured; `write` escapes the words. */
function painted(text: string, segs: Seg[] | undefined, offset = 0, write: (s: string) => string = escTeeth): string {
  if (!segs?.length) return write(text);
  return paint(text, segs, offset)
    .map((x) => (x.color && COLOR.test(x.color) ? `<span class="pp-hl" style="background-color:${x.color}">${write(x.text)}</span>` : write(x.text)))
    .join("");
}
/** The whole text in one colour. */
const whole = (text: string, color: string | undefined): Seg[] | undefined => (color ? [{ from: 0, to: text.length, color }] : undefined);

/** A list section (complaints, history, findings…): entity + optional note per line. */
function listItems(raw: string[], st: SectionStyle, c: Ctx, marks: Record<string, Seg[]> = {}, asWritten = ""): string[] {
  const e = c.p.entity;
  const n = c.p.note;
  const o = { inheritFont: c.font };
  return raw.map((line) => {
    const [entity, note] = n && line !== asWritten ? splitNote(line) : [line, ""];
    const segs = marks[line];
    const entityHtml = painted(entity, segs);
    // The note is the end of the line.
    const noteHtml = note ? painted(note, segs, line.length - note.length) : "";
    const ent = e && e.show ? span("pp-p-entity", partCss(e, o), mark(e, entityHtml), "entity") : "";
    if (!note || !n || !n.show) return ent || entityHtml;
    if (st.notePlacement === "below") return `${ent}<div class="pp-p-note" data-part="note" style="${join(textCss(n, o), boxCss(n))}">${mark(n, noteHtml)}</div>`;
    return `${ent}${ent ? `<span class="pp-sep">${esc(st.noteSeparator)}</span>` : ""}${span("pp-p-note", partCss(n, o), mark(n, noteHtml), "note")}`;
  });
}

/** Instruction columns: % widths are shares of the row; mm, px and in are fixed; no width takes the rest. */
export function sigColumns(widths: (Len | null)[]): string {
  const pct = widths.reduce((a, w) => a + (w && w.u === "pct" ? w.v : 0), 0);
  return widths
    .map((w) => {
      if (!w || w.v <= 0) return "minmax(0, 1fr)";
      if (w.u !== "pct") return lenCss(w);
      return `minmax(0, ${((w.v / (pct || 100)) * 100).toFixed(3)}fr)`;
    })
    .join(" ");
}

function renderRx(d: SheetData, st: SectionStyle, c: Ctx): string {
  if (!d.medications.length) return "";
  const p = c.p;
  const o = { inheritFont: c.font };
  const order = st.sigOrder.filter((k) => p[k]?.show);
  const cols = sigColumns(order.map((k) => p[k].width));
  const meds = d.medications.map((m) => {
    // Alternate brands follow the name: "Tab. Napa 500 mg / Tab. Ace 500 mg".
    const name = [[m.form, m.brandName, m.strength].filter(Boolean).join(" "), ...(m.alternates ?? [])].join(" / ");
    const values: Record<SigPart, string> = {
      dose: [m.dose, m.frequency].filter(Boolean).join(" · "),
      duration: m.duration,
      remarks: m.instructionBn || m.instruction,
    };
    const entity = p.entity.show ? span("pp-p-entity", partCss(p.entity, o), mark(p.entity, painted(name, whole(name, m.hl.name), 0, esc)), "entity") : "";
    let generic = "";
    if (p.generic.show && m.genericName) {
      generic =
        st.genericPlacement === "below"
          ? `<div class="pp-p-generic" data-part="generic" style="${join(textCss(p.generic, o), boxCss(p.generic))}">${mark(p.generic, esc(m.genericName))}</div>`
          : ` ${span("pp-p-generic", partCss(p.generic, o), mark(p.generic, `(${esc(m.genericName)})`), "generic")}`;
    }
    // When later doses follow, the part printed last ends with the joiner: "…১৫ দিন, এরপর,".
    const then = m.steps?.length ? m.then.trim() : "";
    let thenOnly = "";
    if (then) {
      const last = order.filter((k) => values[k]).pop();
      if (last) values[last] = `${values[last]}, ${then},`;
      else thenOnly = `${then},`;
    }
    // Schedule, duration and remarks share one row, in their order and widths, so every medicine lines up.
    let sig = order.length && order.some((k) => values[k])
      ? `<div class="pp-sig" data-part="instructions" style="grid-template-columns:${cols}">${order
          .map((k) => `<span class="pp-p-${k}" data-part="${k}" style="${join(textCss(p[k], o), boxCss(p[k]))}">${mark(p[k], k === "remarks" ? painted(values[k], whole(m.instructionBn || m.instruction, m.hl.note), 0, esc) : esc(values[k]))}</span>`)
          .join("")}</div>`
      : "";
    // Step rows span the full width: the dose style without the dose column's width.
    const stepDose = (html: string) => `<div class="pp-sig is-step">${span("pp-p-dose", join(textCss(p.dose, o), boxCss(p.dose)), mark(p.dose, html), "dose")}</div>`;
    if (thenOnly) sig += stepDose(esc(thenOnly));
    // Later doses, each on its own full-width row: a step's own medicine (like the name), or a dose.
    const steps = (m.steps ?? [])
      .map((r) =>
        r.kind === "med"
          ? `<div class="pp-med-head is-step">${span("pp-p-entity", partCss(p.entity, o), mark(p.entity, esc(r.text)), "entity")}</div>`
          : stepDose(esc(r.text)),
      )
      .join("");
    return `<div class="pp-med-head">${entity}${generic}</div>${sig}${steps}`;
  });
  return renderItems(meds, st, c, "pp-meds");
}

function builtinBody(b: BuiltinSection, d: SheetData, st: SectionStyle, c: Ctx): string {
  const rx = d.rx;
  const list = (raw: string[]) => renderItems(listItems(raw, st, c, rx.marks, rx.vitalsLine), st, c);
  switch (b) {
    case "chiefComplaint":
      return list(lines(rx.chiefComplaint));
    case "history":
      return list(lines(rx.clinicalHistory));
    case "onExamination":
      return list([...(d.visit.vitalsSummary ? [d.visit.vitalsSummary] : []), ...lines(rx.onExamination).filter((l) => !rx.diagrams.some((f) => f.line === l))]) + renderDiagrams(d);
    case "investigations":
      return list(rx.investigations);
    case "diagnosis":
      return list(lines(rx.diagnosis));
    case "advice":
      return list(lines(rx.adviceBn || rx.advice).filter((l) => !(rx.treatment ?? []).some((t) => t.line === l) && !(rx.extras ?? []).some((x) => x.lines.includes(l))));
    case "followUp": {
      if (!rx.followUpDate) return "";
      const e = c.p.entity;
      return `<p class="pp-followup" data-part="entity" style="${join(textCss(e, { align: true, inheritFont: c.font }), boxCss(e))}">${mark(e, esc(dmy(rx.followUpDate)))}</p>`;
    }
    case "rx":
      return renderRx(d, st, c);
    case "signature":
      return ""; // renderSignature
  }
}

/** Signature image (or a line to sign on) with the label centred under it. */
function renderSignature(s: BodySection, d: SheetData, c: Ctx): string {
  const { title, image } = c.p;
  const src = image.show ? d.prescriber.signatureDataUrl : "";
  const w = image.width && image.width.v > 0 ? lenCss(image.width) : "";
  const sign = src
    ? `<img class="pp-sign-img" src="${esc(src)}" alt=""${w ? ` style="width:100%;max-height:none"` : ""}>`
    : `<div class="pp-sign-line"></div>`;
  // The section title is the label, so it prints even when section titles are off.
  const label = title.show && s.title ? `<p class="pp-sign-label" data-part="title" style="${join(textCss(title, { inheritFont: c.font }), boxCss(title))}">${mark(title, esc(s.title))}</p>` : "";
  return `<div class="pp-sign is-${image.align}" data-part="image"><div class="pp-sign-box"${w ? ` style="width:${w}"` : ""}>${sign}${label}</div></div>`;
}

const LIST_SAMPLE = ["Low salt diet, 3 months", "Walk 30 minutes daily"];

const writingLines = (n: number) => `<div class="pp-lines" style="height:${(n * 6).toFixed(1)}mm"></div>`;

/**
 * The oncology treatment, above Advice in the same style. It prints even when
 * the profile hides Advice: it holds medicines.
 */
function renderTreatment(advice: BodySection, cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions): string {
  const rows = d.rx.treatment ?? [];
  if (!rows.length) return "";
  return renderSection({ ...advice, id: `${advice.id}-treatment`, title: ONCOLOGY_TREATMENT, show: true }, cfg, d, opts, (st, c) =>
    renderItems(
      rows.map((r) => {
        // The whole head in the entity style: its commas are not an "item, note".
        const [head] = listItems([r.head], st, { ...c, p: { ...c.p, note: undefined as never } });
        const meds = r.items.map((t) => `<li>${mark(c.p.entity, esc(t))}</li>`).join("");
        return meds ? `${head}<ul class="pp-treatment">${meds}</ul>` : head;
      }),
      { ...st, itemLayout: "stacked" },
      c,
    ),
  );
}

/** Glasses, physiotherapy and diet chart, each under its own title, in the Advice style; they print even when the profile hides Advice. */
function renderExtras(advice: BodySection, cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions): string {
  return (d.rx.extras ?? [])
    .map((x, i) =>
      renderSection({ ...advice, id: `${advice.id}-extra${i}`, title: x.title, show: true }, cfg, d, opts, (st, c) => {
        const css = c.p.entity ? partCss(c.p.entity, { inheritFont: c.font }) : "";
        const cell = (t: string) => t.split("\n").map((l) => painted(l, d.rx.marks[l], 0, esc)).join("<br>");
        const table = x.table
          ? `<table class="pp-extra" style="${css}"><thead><tr>${x.table.heads.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${x.table.rows
              .map((r) => `<tr>${r.map((v, j) => (j ? `<td>${cell(v)}</td>` : `<th>${cell(v)}</th>`)).join("")}</tr>`)
              .join("")}</tbody></table>`
          : "";
        // Each text whole in the entity style: its commas are not an "item, note".
        const items = x.items.map((it) => {
          const [text] = listItems([it.text], st, { ...c, p: { ...c.p, note: undefined as never } }, it.hl?.name ? { [it.text]: whole(it.text, it.hl.name)! } : {});
          return it.note ? `${text}<div class="pp-extra-note">${painted(it.note, whole(it.note, it.hl?.note), 0, esc)}</div>` : text;
        });
        return table + (items.length ? renderItems(items, { ...st, itemLayout: "stacked" }, c) : "");
      }),
    )
    .join("");
}

function renderSection(s: BodySection, cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions, bodyOf?: (st: SectionStyle, c: Ctx) => string): string {
  if (!s.show) return "";
  const [, pageH] = pageSizeMm(cfg.page);
  const st = s.style;
  const p = resolveParts(cfg, s);
  const c: Ctx = { p, font: p.section?.font || cfg.page.fontFamily, pageH };
  let body = "";
  const isSignature = s.kind === "builtin" && s.builtin === "signature";
  if (bodyOf) body = bodyOf(st, c);
  else if (isSignature) body = renderSignature(s, d, c);
  else if (s.kind === "builtin") body = builtinBody(s.builtin, d, st, c);
  else if (s.kind === "list") {
    // The designer's preview has no prescription: sample lines show the style.
    const raw = d.rx.custom[s.id]?.length ? d.rx.custom[s.id] : opts.preview && !opts.noPlaceholders ? LIST_SAMPLE : [];
    body = renderItems(listItems(raw, st, c, d.rx.marks), st, c);
  }
  else if (s.kind === "text") body = s.html.replace(/<[^>]*>/g, "").trim() || /<img/i.test(s.html) ? `<div class="pp-rich" data-part="text">${fillRichText(s.html, d)}</div>` : "";
  else {
    const h = lenMm(s.height, pageH).toFixed(2);
    body = `<div class="pp-space${s.ruled ? " is-ruled" : ""}" data-part="space" style="height:${h}mm"></div>`;
  }
  if (!body) {
    // No data: lines to write on, or leave the section out (the preview keeps a faint placeholder).
    if (st.emptyLines > 0) body = writingLines(st.emptyLines);
    else if (opts.preview && !opts.noPlaceholders) body = `<p class="pp-empty">No ${esc(s.title || "data")} on this prescription: left out when printing</p>`;
    else return "";
  }
  const t = p.title;
  const isRx = s.kind === "builtin" && s.builtin === "rx";
  const title =
    !isSignature && cfg.body.showTitles && t?.show && s.title
      ? `<h3 class="pp-title${isRx ? " is-rx" : ""}" data-part="title" style="${partCss(t, { align: true, inheritFont: c.font })}">${mark(t, esc(s.title))}</h3>`
      : "";
  const hl = opts.preview && opts.highlightId === s.id ? " is-highlight" : "";
  const box = p.section;
  const style = join(
    box ? textCss(box, { cascade: true, inheritFont: cfg.page.fontFamily }) : "",
    boxCss(box ?? NO_BOX_CSS, { top: lenMm(st.spaceBefore, pageH), bottom: lenMm(st.spaceAfter, pageH) }),
  );
  return `<section class="pp-section${hl}" data-section="${esc(s.id)}" data-part="section" style="${style}">${title}${body}</section>`;
}

function renderBody(cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions) {
  const b = cfg.body;
  const [w] = pageSizeMm(cfg.page);
  const col = (c: 0 | 1) =>
    b.sections
      .filter((s) => (b.columns === 1 ? true : s.column === c))
      .map((s) => (s.kind === "builtin" && s.builtin === "advice" ? renderExtras(s, cfg, d, opts) + renderTreatment(s, cfg, d, opts) : "") + renderSection(s, cfg, d, opts))
      .join("");
  if (b.columns === 1) return `<div class="pp-body is-one"><div class="pp-col">${col(0)}</div></div>`;
  const gap = lenMm(b.gap, w).toFixed(2);
  const left = b.split.u === "pct" ? `${Math.min(80, Math.max(20, b.split.v))}%` : lenCss(b.split);
  const style = `grid-template-columns:${left} minmax(0,1fr);column-gap:${gap}mm`;
  const second = b.divider ? ` style="border-left:0.75px solid ${COLOR.test(b.dividerColor) ? b.dividerColor : "#333"};padding-left:${gap}mm"` : "";
  return `<div class="pp-body is-two${b.divider ? " has-divider" : ""}" style="${style}"><div class="pp-col">${col(0)}</div><div class="pp-col"${second}>${col(1)}</div></div>`;
}

// ---------------------------------------------------------------------------
// Sheet
// ---------------------------------------------------------------------------

/** Title, date, text, and the doctor's signature with name and BMDC number. */
function renderCertificate(c: CertificateBody, d: SheetData): string {
  const p = d.prescriber;
  const id = d.patient.code ? `<span>Patient ID: ${esc(d.patient.code)}</span>` : "<span></span>";
  const bmdc = p.bmdc && p.bmdc !== "—" ? `<div>BMDC Reg. No. ${esc(p.bmdc)}</div>` : "";
  const sign = p.signatureDataUrl ? `<img class="pp-sign-img" src="${esc(p.signatureDataUrl)}" alt="">` : "";
  return (
    `<div class="pp-cert"><div class="pp-cert-title" role="heading" aria-level="1">${esc(c.title)}</div><div class="pp-cert-meta">${id}<span>Date: ${esc(dmy(d.rx.authoredOn))}</span></div>` +
    `<div class="pp-cert-text pp-rich">${sanitize(c.html)}</div>` +
    `<div class="pp-cert-sign">${sign}<div class="pp-cert-line"></div><strong>${esc(p.name)}</strong>${p.qualification ? `<div>${esc(p.qualification)}</div>` : ""}${bmdc}</div></div>`
  );
}

export function renderSheet(cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions = {}): { html: string; css: string; widthMm: number; heightMm: number } {
  if (cfg.signature) d = { ...d, prescriber: { ...d.prescriber, signatureDataUrl: cfg.signature } };
  const [w, h] = pageSizeMm(cfg.page);
  const m = sidesMm(cfg.page.margin, w, h);
  const p = sidesMm(cfg.page.padding, w, h);
  const f = (n: number) => n.toFixed(2);
  const style = [
    `width:${w}mm`,
    `min-height:${h}mm`,
    `padding:${f(m.top)}mm ${f(m.right)}mm ${f(m.bottom)}mm ${f(m.left)}mm`,
    `font-family:${cssFont(cfg.page.fontFamily)}`,
    `font-size:${cfg.page.fontSize}${cfg.page.fontUnit}`,
    `--pp-accent:${COLOR.test(cfg.page.accent) ? cfg.page.accent : "#0b5f4b"}`,
  ].join(";");
  const inner = `padding:${f(p.top)}mm ${f(p.right)}mm ${f(p.bottom)}mm ${f(p.left)}mm;min-height:${f(h - m.top - m.bottom)}mm`;
  const html = `<div class="pp-sheet" style="${style}"><div class="pp-inner" style="${inner}">${renderBand("header", cfg.header, d, cfg, opts)}${opts.certificate ? renderCertificate(opts.certificate, d) : renderPatient(cfg, d) + renderBody(cfg, d, opts)}${renderBand("footer", cfg.footer, d, cfg, opts)}</div></div>`;
  return { html, css: SHEET_CSS, widthMm: w, heightMm: h };
}

const NO_BOX_CSS: BoxStyle = { margin: null, padding: null, border: null, background: "", radius: null };

export const SHEET_CSS = `
@import url("${BANGLA_FONTS_URL}");
/* geometricPrecision: letters as wide on screen as on paper, so lines and pages break at the same word. */
.pp-sheet { box-sizing: border-box; background: #fff; color: #111; line-height: 1.35; text-rendering: geometricPrecision; }
.pp-sheet *, .pp-sheet *::before, .pp-sheet *::after { box-sizing: border-box; }
.pp-inner { display: flex; flex-direction: column; }
.pp-band { display: grid; gap: 4mm; align-items: start; padding-bottom: 2.5mm; }
.pp-footer { break-inside: avoid; margin-top: auto; padding-top: 2.5mm; padding-bottom: 0; }
.pp-band.is-preprinted { opacity: 0.3; }
.pp-band.is-preprinted, .pp-band.is-reserved { flex: none; overflow: hidden; }
.pp-band.is-reserved { visibility: hidden; }
.pp-cell { min-width: 0; overflow-wrap: anywhere; }
.pp-rich p { margin: 0; min-height: 1em; }
.pp-rich ul, .pp-rich ol { margin: 0; padding-left: 1.2em; }
.pp-rich h1, .pp-rich h2, .pp-rich h3 { margin: 0; }
.pp-rich img { max-width: 100%; height: auto; }
.pp-rich mark { padding: 0 1px; }
.pp-signature { max-height: 14mm; }
.pp-logo { max-height: 18mm; }
.pp-qr { width: 20mm; height: 20mm; vertical-align: top; }
.pp-patient { display: flex; flex-wrap: wrap; gap: 1mm 5mm; padding: 2mm 0; }
.pp-patient.is-grid { display: grid; }
.pp-patient.has-divider { border-bottom: 0.75px solid #333; }
.pp-patient-box { display: flex; align-items: center; gap: 1mm 4mm; }
.pp-patient-box > .pp-patient { flex: 1 1 0; min-width: 0; }
.pp-patient-box.is-left { flex-direction: row-reverse; }
.pp-patient-box.is-above, .pp-patient-box.is-below { flex-direction: column; align-items: stretch; }
.pp-patient-box.is-above { flex-direction: column-reverse; }
.pp-patient-box.is-above > .pp-patient, .pp-patient-box.is-below > .pp-patient { flex: none; }
.pp-patient-box.has-divider { border-bottom: 0.75px solid #333; }
.pp-barcode { flex: none; max-width: 100%; line-height: 1.15; }
.pp-barcode-svg { display: block; width: 100%; height: 100%; }
.pp-pfield { white-space: nowrap; }
.pp-patient.is-grid .pp-pfield { white-space: normal; }
.pp-blank { display: inline-block; min-width: 18mm; border-bottom: 0.5px dotted #666; }
.pp-body { display: grid; padding-top: 3mm; flex: 1; align-items: start; }
.pp-body.has-divider .pp-col + .pp-col { align-self: stretch; }
.pp-col { min-width: 0; }
/* Only on a prescription of several pages (pages.ts). */
.pp-page-no { flex: none; padding: 1mm 0; text-align: right; font-size: 0.85em; line-height: 1.2; }
.pp-section { break-inside: avoid; }
.pp-title { margin: 0 0 1mm; font-size: 1.05em; }
.pp-title.is-rx { line-height: 1; }
.pp-list { margin: 0; padding-left: 1.2em; }
.pp-list li:last-child { margin-bottom: 0 !important; }
.pp-runon { margin: 0; }
.pp-teeth { display: inline-grid; grid-template-columns: auto auto; vertical-align: middle; margin: 0.5mm 1mm; font-size: 0.85em; line-height: 1.2; white-space: nowrap; }
.pp-teeth > span { min-width: 2.5mm; min-height: 1.2em; padding: 0 0.8mm; }
.pp-teeth > span:nth-child(odd) { border-right: 0.75px solid currentColor; text-align: right; }
.pp-teeth > span:nth-child(-n+2) { border-bottom: 0.75px solid currentColor; }
.pp-extra { border-collapse: collapse; width: 100%; margin: 0 0 1mm; }
.pp-extra th, .pp-extra td { border: 0.2mm solid #999; padding: 0.6mm 1.4mm; text-align: left; vertical-align: top; font-weight: inherit; }
.pp-extra thead th { font-weight: 600; }
.pp-extra tbody tr { break-inside: avoid; }
.pp-extra-note { opacity: 0.8; font-size: 0.92em; }
.pp-treatment { margin: 0; padding-left: 3.5mm; list-style-type: "– "; }
.pp-diagrams { display: flex; flex-wrap: wrap; gap: 1.5mm 3mm; margin-top: 1mm; }
.pp-diagrams figure { width: 20mm; margin: 0; text-align: center; font-size: 0.7em; line-height: 1.15; break-inside: avoid; }
.pp-diagrams figure.is-wide { width: 40mm; }
/* --pp-picture: set by fit.ts when smaller pictures save a page. The words keep their width. */
.pp-diagrams figure.is-picture { width: var(--pp-mm); max-width: 100%; font-size: 0.85em; text-align: left; }
.pp-diagrams .is-picture svg { width: calc(100% * var(--pp-picture, 1)); }
.pp-diagrams figcaption { overflow-wrap: anywhere; }
.pp-diagrams ol { margin: 0.5mm 0 0; padding-left: 1.5em; }
.pp-diagrams svg { display: block; width: 100%; height: auto; }
.pp-p-generic { font-size: 0.85em; color: #444; }
.pp-hl { padding: 0 0.12em; border-radius: 0.12em; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.pp-sig { display: grid; column-gap: 2mm; font-size: 0.95em; }
.pp-sig > span { min-width: 0; overflow-wrap: anywhere; }
.pp-p-remarks { font-size: 0.95em; }
.pp-followup { margin: 0; }
.pp-sign { display: flex; }
.pp-sign.is-center { justify-content: center; }
.pp-sign.is-right { justify-content: flex-end; }
.pp-sign-box { max-width: 100%; text-align: center; }
.pp-sign-img { display: block; margin: 0 auto; max-width: 100%; max-height: 14mm; }
.pp-sign-line { width: 40mm; max-width: 100%; height: 8mm; margin: 0 auto; border-bottom: 0.75px solid #333; }
.pp-sign-label { margin: 0.5mm 0 0; }
.pp-space { border-bottom: 0.5px dashed #bbb; }
.pp-space.is-ruled, .pp-lines { border-bottom: 0; background-image: repeating-linear-gradient(to bottom, transparent 0, transparent calc(6mm - 0.5px), #bbb calc(6mm - 0.5px), #bbb 6mm); }
.pp-empty { margin: 0; color: #aaa; font-style: italic; font-size: 0.85em; }
.pp-cert { display: flex; flex: 1; flex-direction: column; padding: 6mm 2mm 4mm; }
.pp-cert-title { margin: 0 0 6mm; font-size: 1.5em; font-weight: 700; text-align: center; text-decoration: underline; text-underline-offset: 1.2mm; }
.pp-cert-meta { display: flex; justify-content: space-between; gap: 4mm; margin-bottom: 5mm; }
.pp-cert-text { font-size: 1.08em; line-height: 1.65; overflow-wrap: anywhere; }
.pp-cert-sign { align-self: flex-end; min-width: 45mm; max-width: 60%; margin-top: 16mm; text-align: center; break-inside: avoid; }
.pp-cert-line { margin-bottom: 1mm; border-top: 0.75px solid #333; }
.pp-section.is-highlight { outline: 1.5px dashed #2f80ed; outline-offset: 1mm; border-radius: 1mm; }
`;
