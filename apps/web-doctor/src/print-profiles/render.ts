/**
 * Print profile renderer. The live preview and the printed page both call
 * `renderSheet`, so the preview is what prints (FEATURE_PLAN goal 5).
 * Output is an HTML string plus scoped CSS (`.pp-sheet …`).
 */

import DOMPurify from "dompurify";
import { splitTeeth, teethCross } from "../editor/sections/specialties/dentistry/teeth";
import { ENT_DIAGRAMS } from "../editor/sections/specialties/ent/diagrams";
import type { buildPayload } from "../lib/padPrint";
import { pageSizeMm } from "./defaults";
import type {
  BandConfig,
  BodySection,
  BuiltinSection,
  LenUnit,
  ListMarker,
  PartStyle,
  PatientFieldKey,
  PrintProfileConfig,
  SectionStyle,
  SigPart,
  TextStyle,
} from "./types";
import { lenCss, lenMm, sidesMm } from "./units";

export type SheetData = ReturnType<typeof buildPayload>;

export type RenderOptions = {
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
  };
}

/** Sanitises rich text, then fills `{{field}}` tokens with escaped values. */
export function fillRichText(html: string, d: SheetData): string {
  const values = tokenValues(d);
  return sanitize(html).replace(/\{\{\s*([a-zA-Z.]+)\s*\}\}/g, (all, key: string) => values[key] ?? all);
}

const COLOR = /^#[0-9a-f]{3,8}$/i;
const cssFont = (f: string) => f.replace(/["<>;{}]/g, (c) => (c === '"' ? "'" : ""));

/** Inline CSS for a text style. Unset values inherit from the page. */
export function textCss(t: TextStyle, opts: { align?: boolean } = {}): string {
  const out: string[] = [];
  if (t.font) out.push(`font-family:${cssFont(t.font)}`);
  if (t.size) out.push(`font-size:${t.size}${t.sizeUnit}`);
  out.push(`font-weight:${t.bold ? 700 : 400}`);
  out.push(`font-style:${t.italic ? "italic" : "normal"}`);
  if (t.underline) out.push("text-decoration:underline");
  if (t.uppercase) out.push("text-transform:uppercase");
  if (t.color && COLOR.test(t.color)) out.push(`color:${t.color}`);
  if (opts.align && t.align !== "left") out.push(`text-align:${t.align}`);
  return out.join(";");
}

function partCss(p: PartStyle, opts: { align?: boolean } = {}): string {
  const w = p.width && p.width.v > 0 ? `;display:inline-block;vertical-align:top;width:${lenCss(p.width)}` : "";
  return textCss(p, opts) + w;
}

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
function renderItems(items: string[], st: SectionStyle, pageH: number, cls = ""): string {
  if (!items.length) return "";
  if (st.itemLayout === "inline") {
    const sep = `<span class="pp-sep">${esc(st.itemSeparator)}</span>`;
    return `<p class="pp-runon ${cls}">${items.map((h, i) => `<span class="pp-item">${esc(MARKER_TEXT[st.marker](i))}${h}</span>`).join(sep)}</p>`;
  }
  const tag = st.marker === "number" ? "ol" : "ul";
  const gap = `${lenMm(st.itemGap, pageH).toFixed(2)}mm`;
  const style = `list-style-type:${MARKER_CSS[st.marker]}${st.marker === "none" ? ";padding-left:0" : ""}`;
  return `<${tag} class="pp-list ${cls}" style="${style}">${items.map((h) => `<li style="margin-bottom:${gap}">${h}</li>`).join("")}</${tag}>`;
}

const span = (cls: string, css: string, html: string) => `<span class="${cls}" style="${css}">${html}</span>`;

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

function renderBand(kind: "header" | "footer", b: BandConfig, d: SheetData, cfg: PrintProfileConfig, opts: RenderOptions) {
  if (!b.enabled) return "";
  const [, h] = pageSizeMm(cfg.page);
  const prePrinted = cfg.page.mode === "pad";
  const cls = `pp-band pp-${kind}${prePrinted ? (opts.preview ? " is-preprinted" : " is-reserved") : ""}`;
  const minH = lenMm(b.minHeight, h);
  const style = [
    `grid-template-columns:${gridColumns(b.widths, b.widthUnit, b.columns)}`,
    minH ? `min-height:${minH.toFixed(2)}mm` : "",
    b.divider ? `border-${kind === "header" ? "bottom" : "top"}:1.5px solid ${COLOR.test(b.dividerColor) ? b.dividerColor : "#333"}` : "",
  ]
    .filter(Boolean)
    .join(";");
  const cells = b.cells
    .slice(0, b.columns)
    .map((html) => `<div class="pp-cell pp-rich">${fillRichText(html, d)}</div>`)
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
  const labelCss = textCss(pt.label);
  const valueCss = textCss(pt.value);
  const items = pt.fields
    .filter((f) => f.show)
    .map((f) => {
      const v = patientValue(f.key, d);
      // An empty value prints as a line to write on.
      const value = v ? span("pp-pvalue", valueCss, esc(v)) : `<span class="pp-blank"></span>`;
      return `<span class="pp-pfield">${span("pp-plabel", labelCss, `${esc(f.label)}:`)} ${value}</span>`;
    })
    .join("");
  if (!items) return "";
  const style = pt.layout === "grid" ? `grid-template-columns:repeat(${pt.gridColumns},minmax(0,1fr))` : "";
  return `<div class="pp-patient is-${pt.layout}${pt.divider ? " has-divider" : ""}" style="${style}">${items}</div>`;
}

/** Escaped text, with a tooth selection drawn as the quadrant cross. */
function escTeeth(s: string): string {
  const t = splitTeeth(s);
  if (!t) return esc(s);
  const c = teethCross(t.teeth);
  return `${esc(t.before)}<span class="pp-teeth"><span>${c.UR}</span><span>${c.UL}</span><span>${c.LR}</span><span>${c.LL}</span></span>${esc(t.after)}`;
}

/** Diagrams the doctor chose, in rows under the findings. */
function renderDiagrams(d: SheetData): string {
  const figs = d.rx.diagrams.filter((id) => id in ENT_DIAGRAMS).map((id) => `<figure class="${id === "drumBoth" ? "is-wide" : ""}">${ENT_DIAGRAMS[id].svg}<figcaption>${esc(ENT_DIAGRAMS[id].title)}</figcaption></figure>`);
  return figs.length ? `<div class="pp-diagrams">${figs.join("")}</div>` : "";
}

/** A list section (complaints, history, findings…): entity + optional note per line. */
function listItems(raw: string[], st: SectionStyle): string[] {
  const e = st.parts.entity;
  const n = st.parts.note;
  return raw.map((line) => {
    const [entity, note] = n ? splitNote(line) : [line, ""];
    const ent = e && e.show ? span("pp-p-entity", partCss(e), escTeeth(entity)) : "";
    if (!note || !n || !n.show) return ent || escTeeth(entity);
    if (st.notePlacement === "below") return `${ent}<div class="pp-p-note" style="${textCss(n)}">${escTeeth(note)}</div>`;
    return `${ent}${ent ? `<span class="pp-sep">${esc(st.noteSeparator)}</span>` : ""}${span("pp-p-note", partCss(n), escTeeth(note))}`;
  });
}

function renderRx(d: SheetData, st: SectionStyle, pageH: number): string {
  if (!d.medications.length) return "";
  const p = st.parts;
  const meds = d.medications.map((m) => {
    // Alternate brands follow the name: "Tab. Napa 500 mg / Tab. Ace 500 mg".
    const name = [[m.form, m.brandName, m.strength].filter(Boolean).join(" "), ...(m.alternates ?? [])].join(" / ");
    const values: Record<SigPart, string> = {
      dose: [m.dose, m.frequency].filter(Boolean).join(st.sigSeparator),
      duration: m.duration,
      remarks: m.instructionBn || m.instruction,
    };
    const entity = p.entity.show ? span("pp-p-entity", partCss(p.entity), esc(name)) : "";
    let generic = "";
    if (p.generic.show && m.genericName) {
      generic =
        st.genericPlacement === "below"
          ? `<div class="pp-p-generic" style="${textCss(p.generic)}">${esc(m.genericName)}</div>`
          : ` ${span("pp-p-generic", partCss(p.generic), `(${esc(m.genericName)})`)}`;
    }
    const order = st.sigOrder.filter((k) => p[k]?.show);
    // When later doses follow, the part printed last ends with the joiner: "…১৫ দিন, এরপর,".
    const then = m.steps?.length ? m.then.trim() : "";
    let thenOnly = "";
    if (then) {
      const shown = order.filter((k) => values[k]);
      const remarksBelow = st.sigLayout !== "columns" && !st.remarksSameLine && shown.includes("remarks");
      const last = remarksBelow ? "remarks" : shown[shown.length - 1];
      if (last) values[last] = `${values[last]}, ${then},`;
      else thenOnly = `${then},`;
    }
    let sig = "";
    if (st.sigLayout === "columns") {
      // Fixed-width cells so every medicine lines up; a cell without a width takes the rest.
      const cells = order
        .map((k) => {
          const w = p[k].width && p[k].width!.v > 0 ? `flex:0 0 ${lenCss(p[k].width!)}` : "flex:1 1 0";
          return `<span class="pp-p-${k}" style="${textCss(p[k])};${w}">${esc(values[k])}</span>`;
        })
        .join("");
      sig = `<div class="pp-sig is-cols">${cells}</div>`;
    } else {
      const inline = order.filter((k) => (k === "remarks" ? st.remarksSameLine : true) && values[k]);
      const line = inline.map((k) => span(`pp-p-${k}`, partCss(p[k]), esc(values[k]))).join(`<span class="pp-sep">${esc(st.sigSeparator)}</span>`);
      sig = line ? `<div class="pp-sig">${line}</div>` : "";
      if (!st.remarksSameLine && order.includes("remarks") && values.remarks) {
        sig += `<div class="pp-p-remarks" style="${textCss(p.remarks)}">${esc(values.remarks)}</div>`;
      }
    }
    if (thenOnly) sig += `<div class="pp-sig">${span("pp-p-dose", partCss(p.dose), esc(thenOnly))}</div>`;
    // Later doses, each on its own row: a step's own medicine (like the name), or a dose.
    const steps = (m.steps ?? [])
      .map((r) =>
        r.kind === "med"
          ? `<div class="pp-med-head is-step">${span("pp-p-entity", partCss(p.entity), esc(r.text))}</div>`
          : `<div class="pp-sig is-step">${span("pp-p-dose", partCss(p.dose), esc(r.text))}</div>`,
      )
      .join("");
    return `<div class="pp-med-head">${entity}${generic}</div>${sig}${steps}`;
  });
  return renderItems(meds, st, pageH, "pp-meds");
}

function builtinBody(b: BuiltinSection, d: SheetData, st: SectionStyle, pageH: number): string {
  const rx = d.rx;
  const list = (raw: string[]) => renderItems(listItems(raw, st), st, pageH);
  switch (b) {
    case "chiefComplaint":
      return list(lines(rx.chiefComplaint));
    case "history":
      return list(lines(rx.clinicalHistory));
    case "onExamination":
      return list([...(d.visit.vitalsSummary ? [d.visit.vitalsSummary] : []), ...lines(rx.onExamination)]) + renderDiagrams(d);
    case "investigations":
      return list(rx.investigations);
    case "diagnosis":
      return list(lines(rx.diagnosis));
    case "advice":
      return list(lines(rx.adviceBn || rx.advice));
    case "followUp": {
      if (!rx.followUpDate) return "";
      const e = st.parts.entity;
      return `<p class="pp-followup" style="${textCss(e, { align: true })}">${esc(dmy(rx.followUpDate))}</p>`;
    }
    case "rx":
      return renderRx(d, st, pageH);
    case "signature":
      return ""; // renderSignature
  }
}

/** Signature image (or a line to sign on) with the label centred under it. */
function renderSignature(s: BodySection, d: SheetData): string {
  const { title, image } = s.style.parts;
  const src = image.show ? d.prescriber.signatureDataUrl : "";
  const w = image.width && image.width.v > 0 ? lenCss(image.width) : "";
  const mark = src
    ? `<img class="pp-sign-img" src="${esc(src)}" alt=""${w ? ` style="width:100%;max-height:none"` : ""}>`
    : `<div class="pp-sign-line"></div>`;
  // The section title is the label, so it prints even when section titles are off.
  const label = title.show && s.title ? `<p class="pp-sign-label" style="${textCss(title)}">${esc(s.title)}</p>` : "";
  return `<div class="pp-sign is-${image.align}"><div class="pp-sign-box"${w ? ` style="width:${w}"` : ""}>${mark}${label}</div></div>`;
}

const writingLines = (n: number) => `<div class="pp-lines" style="height:${(n * 6).toFixed(1)}mm"></div>`;

function renderSection(s: BodySection, cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions): string {
  if (!s.show) return "";
  const [, pageH] = pageSizeMm(cfg.page);
  const st = s.style;
  let body = "";
  const isSignature = s.kind === "builtin" && s.builtin === "signature";
  if (isSignature) body = renderSignature(s, d);
  else if (s.kind === "builtin") body = builtinBody(s.builtin, d, st, pageH);
  else if (s.kind === "text") body = s.html.replace(/<[^>]*>/g, "").trim() || /<img/i.test(s.html) ? `<div class="pp-rich">${fillRichText(s.html, d)}</div>` : "";
  else {
    const h = lenMm(s.height, pageH).toFixed(2);
    body = `<div class="pp-space${s.ruled ? " is-ruled" : ""}" style="height:${h}mm"></div>`;
  }
  if (!body) {
    // No data: lines to write on, or leave the section out (the preview keeps a faint placeholder).
    if (st.emptyLines > 0) body = writingLines(st.emptyLines);
    else if (opts.preview && !opts.noPlaceholders) body = `<p class="pp-empty">No ${esc(s.title || "data")} on this prescription: left out when printing</p>`;
    else return "";
  }
  const t = st.parts.title;
  const isRx = s.kind === "builtin" && s.builtin === "rx";
  const title =
    !isSignature && cfg.body.showTitles && t?.show && s.title
      ? `<h3 class="pp-title${isRx ? " is-rx" : ""}${st.titleRule ? " has-rule" : ""}" style="${textCss(t, { align: true })}">${esc(s.title)}</h3>`
      : "";
  const before = lenMm(st.spaceBefore, pageH);
  const hl = opts.preview && opts.highlightId === s.id ? " is-highlight" : "";
  return `<section class="pp-section${hl}" data-section="${esc(s.id)}" style="${before ? `padding-top:${before.toFixed(2)}mm;` : ""}margin-bottom:${lenMm(st.spaceAfter, pageH).toFixed(2)}mm">${title}${body}</section>`;
}

function renderBody(cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions) {
  const b = cfg.body;
  const [w] = pageSizeMm(cfg.page);
  const col = (c: 0 | 1) =>
    b.sections
      .filter((s) => (b.columns === 1 ? true : s.column === c))
      .map((s) => renderSection(s, cfg, d, opts))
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

export function renderSheet(cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions = {}): { html: string; css: string; widthMm: number; heightMm: number } {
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
  const html = `<div class="pp-sheet" style="${style}"><div class="pp-inner" style="${inner}">${renderBand("header", cfg.header, d, cfg, opts)}${renderPatient(cfg, d)}${renderBody(cfg, d, opts)}${renderBand("footer", cfg.footer, d, cfg, opts)}</div></div>`;
  return { html, css: SHEET_CSS, widthMm: w, heightMm: h };
}

export const SHEET_CSS = `
.pp-sheet { box-sizing: border-box; background: #fff; color: #111; line-height: 1.35; }
.pp-sheet *, .pp-sheet *::before, .pp-sheet *::after { box-sizing: border-box; }
.pp-inner { display: flex; flex-direction: column; }
.pp-band { display: grid; gap: 4mm; align-items: start; padding-bottom: 2.5mm; }
.pp-footer { margin-top: auto; padding-top: 2.5mm; padding-bottom: 0; }
.pp-band.is-preprinted { opacity: 0.3; }
.pp-band.is-reserved { visibility: hidden; }
.pp-cell { min-width: 0; overflow-wrap: anywhere; }
.pp-rich p { margin: 0; min-height: 1em; }
.pp-rich ul, .pp-rich ol { margin: 0; padding-left: 1.2em; }
.pp-rich h1, .pp-rich h2, .pp-rich h3 { margin: 0; }
.pp-rich img { max-width: 100%; height: auto; }
.pp-rich mark { padding: 0 1px; }
.pp-signature { max-height: 14mm; }
.pp-logo { max-height: 18mm; }
.pp-patient { display: flex; flex-wrap: wrap; gap: 1mm 5mm; padding: 2mm 0; }
.pp-patient.is-grid { display: grid; }
.pp-patient.has-divider { border-bottom: 0.75px solid #333; }
.pp-pfield { white-space: nowrap; }
.pp-patient.is-grid .pp-pfield { white-space: normal; }
.pp-blank { display: inline-block; min-width: 18mm; border-bottom: 0.5px dotted #666; }
.pp-body { display: grid; padding-top: 3mm; flex: 1; align-items: start; }
.pp-body.has-divider .pp-col + .pp-col { align-self: stretch; }
.pp-col { min-width: 0; }
.pp-section { break-inside: avoid; }
.pp-title { margin: 0 0 1mm; font-size: 1.05em; }
.pp-title.is-rx { line-height: 1; }
.pp-title.has-rule { border-bottom: 0.75px solid currentColor; padding-bottom: 0.5mm; }
.pp-list { margin: 0; padding-left: 1.2em; }
.pp-list li:last-child { margin-bottom: 0 !important; }
.pp-runon { margin: 0; }
.pp-teeth { display: inline-grid; grid-template-columns: auto auto; vertical-align: middle; margin: 0.5mm 1mm; font-size: 0.85em; line-height: 1.2; white-space: nowrap; }
.pp-teeth > span { min-width: 2.5mm; min-height: 1.2em; padding: 0 0.8mm; }
.pp-teeth > span:nth-child(odd) { border-right: 0.75px solid currentColor; text-align: right; }
.pp-teeth > span:nth-child(-n+2) { border-bottom: 0.75px solid currentColor; }
.pp-diagrams { display: flex; flex-wrap: wrap; gap: 1.5mm 3mm; margin-top: 1mm; }
.pp-diagrams figure { width: 20mm; margin: 0; text-align: center; font-size: 0.7em; line-height: 1.15; break-inside: avoid; }
.pp-diagrams figure.is-wide { width: 40mm; }
.pp-diagrams svg { display: block; width: 100%; height: auto; }
.pp-p-generic { font-size: 0.85em; color: #444; }
.pp-sig { font-size: 0.95em; }
.pp-sig.is-cols { display: flex; gap: 2mm; }
.pp-sig.is-cols > span { min-width: 0; }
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
.pp-section.is-highlight { outline: 1.5px dashed #2f80ed; outline-offset: 1mm; border-radius: 1mm; }
`;
