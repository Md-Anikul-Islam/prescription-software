/**
 * Print profile renderer. The live preview and the printed page both call
 * `renderSheet`, so the preview is what prints (FEATURE_PLAN goal 5).
 * Output is an HTML string plus scoped CSS (`.pp-sheet …`).
 */

import DOMPurify from "dompurify";
import type { buildPayload } from "../lib/padPrint";
import { pageSizeMm } from "./defaults";
import type { BandConfig, BodySection, BuiltinSection, PatientFieldKey, PrintProfileConfig } from "./types";

export type SheetData = ReturnType<typeof buildPayload>;

export type RenderOptions = {
  /** Preview shows pre-printed header/footer faintly; print keeps their space blank. */
  preview?: boolean;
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

function gridColumns(widths: number[], unit: BandConfig["widthUnit"], count: number): string {
  const w = widths.slice(0, count).map((x) => (x > 0 ? x : 0));
  if (unit === "mm") return w.map((x) => (x > 0 ? `${x}mm` : "1fr")).join(" ");
  // Percentages become proportions (fr), so the gaps between columns never push past the page edge.
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) return `repeat(${count}, minmax(0, 1fr))`;
  return w.map((x) => `minmax(0, ${((x / sum) * 100).toFixed(3)}fr)`).join(" ");
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

function renderBand(kind: "header" | "footer", b: BandConfig, d: SheetData, cfg: PrintProfileConfig, opts: RenderOptions) {
  if (!b.enabled) return "";
  const prePrinted = cfg.page.mode === "pad";
  const cls = `pp-band pp-${kind}${prePrinted ? (opts.preview ? " is-preprinted" : " is-reserved") : ""}`;
  const style = [
    `grid-template-columns:${gridColumns(b.widths, b.widthUnit, b.columns)}`,
    b.minHeightMm ? `min-height:${b.minHeightMm}mm` : "",
    b.divider ? `border-${kind === "header" ? "bottom" : "top"}:1.5px solid ${esc(b.dividerColor)}` : "",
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
  const items = pt.fields
    .filter((f) => f.show)
    .map((f) => {
      const v = patientValue(f.key, d);
      // An empty value prints as a line to write on.
      const value = v ? `<strong>${esc(v)}</strong>` : `<span class="pp-blank"></span>`;
      return `<span class="pp-pfield"><span class="pp-plabel">${esc(f.label)}:</span> ${value}</span>`;
    })
    .join("");
  if (!items) return "";
  const style = pt.layout === "grid" ? `grid-template-columns:repeat(${pt.gridColumns},minmax(0,1fr))` : "";
  return `<div class="pp-patient is-${pt.layout}${pt.divider ? " has-divider" : ""}" style="${style}">${items}</div>`;
}

function list(items: string[]): string {
  return items.length ? `<ul class="pp-list">${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "";
}

function builtinBody(b: BuiltinSection, d: SheetData): string {
  const rx = d.rx;
  switch (b) {
    case "chiefComplaint":
      return list(lines(rx.chiefComplaint));
    case "history":
      return list(lines(rx.clinicalHistory));
    case "onExamination":
      return list([...(d.visit.vitalsSummary ? [d.visit.vitalsSummary] : []), ...lines(rx.onExamination)]);
    case "investigations":
      return list(rx.investigations);
    case "diagnosis":
      return list(lines(rx.diagnosis));
    case "advice":
      return list(lines(rx.adviceBn || rx.advice));
    case "followUp":
      return rx.followUpDate ? `<p class="pp-followup">${esc(dmy(rx.followUpDate))}</p>` : "";
    case "rx": {
      if (!d.medications.length) return "";
      const meds = d.medications
        .map((m) => {
          const name = [m.form, m.brandName, m.strength].filter(Boolean).join(" ");
          const generic = m.genericName ? ` <span class="pp-generic">(${esc(m.genericName)})</span>` : "";
          const sig = [m.dose, m.frequency, m.duration].filter(Boolean).join(" · ");
          const instr = m.instructionBn || m.instruction;
          return `<li><strong>${esc(name)}</strong>${generic}${sig ? `<div class="pp-sig">${esc(sig)}</div>` : ""}${instr ? `<div class="pp-instr">${esc(instr)}</div>` : ""}</li>`;
        })
        .join("");
      return `<ol class="pp-meds">${meds}</ol>`;
    }
  }
}

function renderSection(s: BodySection, cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions): string {
  if (!s.show) return "";
  let body = "";
  if (s.kind === "builtin") body = builtinBody(s.builtin, d);
  else if (s.kind === "text") body = `<div class="pp-rich">${fillRichText(s.html, d)}</div>`;
  else body = `<div class="pp-space" style="height:${Math.max(0, s.heightMm)}mm"></div>`;
  // Data sections with nothing to print are left out; the preview keeps a faint placeholder.
  if (!body) {
    if (!opts.preview) return "";
    body = `<p class="pp-empty">No ${esc(s.title || "data")} on this prescription</p>`;
  }
  const isRx = s.kind === "builtin" && s.builtin === "rx";
  const title = cfg.body.showTitles && s.title ? `<h3 class="pp-title${isRx ? " is-rx" : ""}">${esc(s.title)}</h3>` : "";
  return `<section class="pp-section">${title}${body}</section>`;
}

function renderBody(cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions) {
  const b = cfg.body;
  const col = (c: 0 | 1) =>
    b.sections
      .filter((s) => (b.columns === 1 ? true : s.column === c))
      .map((s) => renderSection(s, cfg, d, opts))
      .join("");
  if (b.columns === 1) return `<div class="pp-body is-one"><div class="pp-col">${col(0)}</div></div>`;
  const style = `grid-template-columns:${b.leftPct}% minmax(0,1fr)`;
  return `<div class="pp-body is-two${b.divider ? " has-divider" : ""}" style="${style}"><div class="pp-col">${col(0)}</div><div class="pp-col">${col(1)}</div></div>`;
}

// ---------------------------------------------------------------------------
// Sheet
// ---------------------------------------------------------------------------

export function renderSheet(cfg: PrintProfileConfig, d: SheetData, opts: RenderOptions = {}): { html: string; css: string; widthMm: number; heightMm: number } {
  const [w, h] = pageSizeMm(cfg.page);
  const m = cfg.page.margin;
  const p = cfg.page.padding;
  const style = [
    `width:${w}mm`,
    `min-height:${h}mm`,
    `padding:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm`,
    `font-family:${cfg.page.fontFamily.replace(/"/g, "'")}`,
    `font-size:${cfg.page.fontSizePt}pt`,
    `--pp-accent:${esc(cfg.page.accent)}`,
  ].join(";");
  const inner = `padding:${p.top}mm ${p.right}mm ${p.bottom}mm ${p.left}mm;min-height:${h - m.top - m.bottom}mm`;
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
.pp-plabel { color: #333; }
.pp-blank { display: inline-block; min-width: 18mm; border-bottom: 0.5px dotted #666; }
.pp-body { display: grid; gap: 0 4mm; padding-top: 3mm; flex: 1; align-items: start; }
.pp-body.has-divider .pp-col + .pp-col { border-left: 0.75px solid #333; padding-left: 4mm; align-self: stretch; }
.pp-col { min-width: 0; }
.pp-section { margin-bottom: 3mm; break-inside: avoid; }
.pp-title { margin: 0 0 1mm; font-size: 1.05em; font-weight: 700; }
.pp-title.is-rx { font-size: 1.8em; line-height: 1; font-family: Georgia, serif; }
.pp-list { margin: 0; padding-left: 1.1em; }
.pp-list li { margin: 0.3mm 0; }
.pp-meds { margin: 0; padding-left: 1.3em; }
.pp-meds li { margin-bottom: 2.2mm; }
.pp-generic { font-size: 0.85em; color: #444; }
.pp-sig, .pp-instr { font-size: 0.95em; }
.pp-instr { font-style: italic; }
.pp-followup { margin: 0; font-weight: 600; }
.pp-space { border-bottom: 0.5px dashed #bbb; }
.pp-empty { margin: 0; color: #aaa; font-style: italic; font-size: 0.9em; }
`;
