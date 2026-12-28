/** PadRender print bridge — same contract as clinical-os-doctor/pad-print.js */

import { loadDoctorSignature } from "./doctorSignature";
import {
  formatDurationDays,
  formatFrequency,
  freqLocaleFromPad,
} from "./frequency";
import { loadPadLayoutLocal, type PadLayoutV1 } from "./padLayout";
import type { Seg } from "../editor/sections/shared/highlight";
import { patientCode } from "../patients/patientCode";
import { resolveDefaultProfile } from "../print-profiles/api";
import { printWithProfile } from "../print-profiles/print";
import type { ExtraBlock } from "../editor/visit/output";
import type { Figure } from "../editor/sections/specialties/pictures/pictures";

type PadCtx = {
  patient: Record<string, unknown> | null;
  meds: Array<Record<string, unknown>>;
  diagnosis?: string;
  advice?: string;
  adviceBn?: string;
  complaint?: string;
  clinicalHistory?: string;
  onExamination?: string;
  /** The line of `onExamination` that holds the vitals: it prints as written, not as a finding and its note. */
  vitalsLine?: string;
  /** Diagrams printed under On examination (print profiles only). */
  diagrams?: Figure[];
  /** Oncology treatment lines; `line` is also in the advice text, for readers without this heading. */
  treatment?: { line: string; head: string; items: string[] }[];
  /** Glasses, physiotherapy and diet chart; `lines` are also in the advice text, for readers without these headings. */
  /** Printed line → its highlighted stretches. */
  marks?: Record<string, Seg[]>;
  extras?: ExtraBlock[];
  investigations?: string | string[];
  labs?: Array<{
    name?: string | null;
    value?: string | null;
    unit?: string | null;
    flag?: string | null;
  }>;
  followUp?: string;
  /** Print profiles: lines of the doctor's own list sections by section id ("Item, note"). */
  custom?: Record<string, string[]>;
  chamber?: Record<string, unknown> | null;
  doctor?: Record<string, unknown> | null;
  queueRow?: Record<string, unknown> | null;
  rxMeta?: Record<string, unknown> | null;
  paper?: string;
  locale?: string;
  padLayout?: PadLayoutV1 | null;
};

function vitalsSummary(vitals: Record<string, unknown> | null | undefined) {
  if (!vitals || typeof vitals !== "object") return "";
  const bits: string[] = [];
  if (vitals.bp) bits.push(`BP ${vitals.bp}`);
  if (vitals.pulse) bits.push(`Pulse ${vitals.pulse}`);
  if (vitals.tempC != null && vitals.tempC !== "") bits.push(`Temp ${vitals.tempC}°C`);
  if (vitals.spo2 != null && vitals.spo2 !== "") bits.push(`SpO2 ${vitals.spo2}%`);
  return bits.join(" · ");
}

function investigationsFromCtx(ctx: PadCtx): string[] {
  const out: string[] = [];
  const raw = ctx.investigations;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const s = String(item || "").trim();
      if (s) out.push(s);
    }
  } else if (raw) {
    for (const part of String(raw).split(/[\n,;]+/)) {
      const s = part.trim();
      if (s) out.push(s);
    }
  }
  for (const lab of ctx.labs || []) {
    const name = String(lab.name || "").trim();
    if (!name) continue;
    const value = String(lab.value || "").trim();
    const unit = String(lab.unit || "").trim();
    const flag = String(lab.flag || "").trim();
    const line = value
      ? `${name}: ${value}${unit ? ` ${unit}` : ""}${flag ? ` (${flag})` : ""}`
      : name;
    if (!out.some((x) => x.toLowerCase() === line.toLowerCase() || x.toLowerCase() === name.toLowerCase())) {
      out.push(line);
    }
  }
  return out;
}

declare global {
  interface Window {
    PadRender?: {
      mount: (
        host: HTMLElement,
        html: string,
        payload: unknown,
        labels: unknown,
        opts: unknown
      ) => void;
    };
    CLINICAL_OS_PRINT_ROOT?: string;
  }
}

const cache: { html: Record<string, string>; locales: Record<string, unknown>; css: string | null } =
  {
    html: {},
    locales: {},
    css: null,
  };

function printRootHint() {
  if (window.CLINICAL_OS_PRINT_ROOT) return String(window.CLINICAL_OS_PRINT_ROOT);
  return "/print-kit";
}

function patientAppBase() {
  return String(
    window.CLINICAL_OS_PATIENT_URL ||
      import.meta.env.VITE_PATIENT_URL ||
      "http://127.0.0.1:5175"
  ).replace(/\/$/, "");
}

export function patientShareUrl(shareToken: string) {
  if (!shareToken) return "";
  return `${patientAppBase()}/?token=${encodeURIComponent(shareToken)}`;
}

/** A printed row of a medicine's later doses. */
type StepRow = { text: string; kind: "med" | "sig" };

async function loadAsset(relPath: string): Promise<string> {
  if (window.clinicalOSDesktop?.readPrintAsset) {
    return window.clinicalOSDesktop.readPrintAsset(relPath);
  }
  const base = printRootHint().replace(/\/$/, "");
  const url = `${base}/${relPath}`.replace(/\\/g, "/");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load print asset ${relPath}`);
  return res.text();
}

async function loadJson(relPath: string) {
  return JSON.parse(await loadAsset(relPath));
}

function normalizeLocale(locale?: string) {
  const v = String(locale || "en").toLowerCase();
  if (v === "bn" || v === "both") return v;
  return "en";
}

/** Compact patient id for the pad strip (full UUID stays in payload.patient.id). */
export function shortPatientDisplayId(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const hex = s.replace(/-/g, "");
  if (/^[0-9a-fA-F]{8,}$/.test(hex)) return hex.slice(0, 8).toLowerCase();
  if (s.length <= 10) return s;
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

export function buildPayload(ctx: PadCtx) {
  const {
    patient,
    meds,
    diagnosis,
    advice,
    adviceBn,
    complaint,
    clinicalHistory,
    onExamination,
    followUp,
    chamber,
    doctor,
    queueRow,
    rxMeta,
    paper,
    locale,
  } = ctx;

  const authoredOn = String(rxMeta?.authoredOn || new Date().toISOString());
  const verifyCode = String(rxMeta?.verifyCode || "");
  const shareToken = String(rxMeta?.shareToken || "");
  const shareUrl = patientShareUrl(shareToken);
  const verifyApi =
    verifyCode && window.CLINICAL_OS_API_URL
      ? `${String(window.CLINICAL_OS_API_URL).replace(/\/$/, "")}/prescriptions/verify/${verifyCode}`
      : "";
  const qrPayload = shareUrl || verifyApi || verifyCode;
  const paperSize = paper || String(chamber?.paperDefault || "a5");
  const accent = String(chamber?.padAccent || "#0b5f4b");
  const vitals = (queueRow?.vitals || {}) as Record<string, unknown>;
  const investigations = investigationsFromCtx(ctx);
  const padLayout = ctx.padLayout || loadPadLayoutLocal();

  return {
    meta: {
      templateId: "general",
      paper: paperSize === "a4" ? "a4" : "a5",
      locale: normalizeLocale(locale),
      padLayout,
    },
    rx: {
      id: String(rxMeta?.id || `RX-${Date.now()}`),
      version: Number(rxMeta?.version || 1),
      status: "signed",
      authoredOn,
      followUpDate: followUp || "",
      diagnosis: diagnosis || "",
      chiefComplaint: complaint || "",
      clinicalHistory: clinicalHistory || "",
      onExamination: onExamination || "",
      vitalsLine: ctx.vitalsLine ?? "",
      diagrams: ctx.diagrams ?? [],
      treatment: ctx.treatment ?? [],
      extras: ctx.extras ?? [],
      /** Printed line → its highlighted stretches (editor/visit/output.ts). */
      marks: ctx.marks ?? {},
      custom: ctx.custom ?? {},
      investigations,
      advice: advice || "",
      adviceBn: adviceBn || "",
      qrPayload,
      verifyUrl: shareUrl || verifyApi,
      shareUrl,
      shareToken,
      verifyCode,
    },
    prescriber: {
      name: String(doctor?.name || "Doctor"),
      qualification: String(doctor?.qualification || ""),
      bmdc: String(doctor?.bmdc || doctor?.bmdcNumber || "—"),
      phone: String(doctor?.phone || ""),
      signatureDataUrl: loadDoctorSignature()?.dataUrl || "",
    },
    chamber: {
      name: String(chamber?.name || "Chamber"),
      address: String(chamber?.address || ""),
      phone: String(chamber?.phone || ""),
      hours: String(chamber?.hours || ""),
      logoUrl: String(chamber?.logoUrl || ""),
      padAccent: accent,
      paperDefault: paperSize === "a4" ? "a4" : "a5",
    },
    patient: {
      id: String(patient?.id || ""),
      /** "P000123": also what the barcode holds. */
      code: patientCode(Number(patient?.patientNo) || null),
      displayId: patientCode(Number(patient?.patientNo) || null) || shortPatientDisplayId(patient?.id),
      name: String(patient?.name || ""),
      ageYears: patient?.ageYears,
      sex: String(patient?.sex || ""),
      weightKg: patient?.weightKg,
      heightCm: patient?.heightCm,
      phone: String(patient?.phone || ""),
      address: String(patient?.address || ""),
      bloodGroup: String(patient?.bloodGroup || ""),
      dob: String(patient?.dateOfBirth || patient?.dob || ""),
      allergies: Array.isArray(patient?.allergies)
        ? (patient!.allergies as string[]).join(", ")
        : String(patient?.allergies || ""),
    },
    visit: {
      serial: queueRow?.serial != null ? String(queueRow.serial) : "",
      fee: queueRow?.feeBdt ?? chamber?.fee ?? chamber?.feeBdt,
      vitals,
      vitalsSummary: vitalsSummary(vitals),
    },
    medications: (meds || []).map((m, i) => {
      const loc = freqLocaleFromPad(ctx.locale);
      return {
        lineNo: i + 1,
        genericName: String(m.generic || ""),
        brandName: String(m.brand || ""),
        strength: String(m.strength || ""),
        form: String(m.form || ""),
        route: "Oral",
        dose: String(m.dose || ""),
        // Left empty when none was written: formatFrequency would say "Once daily".
        frequency: String(m.frequency || "").trim() ? formatFrequency(m.frequency, loc) : "",
        duration: m.durationDays
          ? formatDurationDays(m.durationDays, loc)
          : String(m.duration || ""),
        quantity: "",
        instruction: String(m.instruction || ""),
        instructionBn: String(m.instructionBn || ""),
        /** Highlight colours of the name and the remarks. */
        hl: (m.hl ?? {}) as { name?: string; note?: string },
        /** Other brands allowed instead ("Tab. Ace 500 mg"), printed after the name. */
        alternates: Array.isArray(m.alternates) ? (m.alternates as unknown[]).map(String).filter(Boolean) : [],
        /** The joiner the first dose row ends with ("…১৫ দিন, এরপর,"), when later doses follow. */
        then: String(m.then || ""),
        /** Later dose rows: a step's own medicine, or a dose (sections/medicine/format.ts rxStepRowsBn). */
        steps: Array.isArray(m.steps) ? (m.steps as StepRow[]).filter((r) => r && typeof r.text === "string" && r.text) : [],
        prnMax: "",
        substitutionAllowed: true,
      };
    }),
  };
}

async function ensureRenderer() {
  if (window.PadRender) return;
  const src = await loadAsset("print/shared/render.js");
  const s = document.createElement("script");
  s.text = src;
  document.head.appendChild(s);
  if (!window.PadRender) throw new Error("PadRender failed to load");
}

async function ensureCss() {
  // Always reload so pad layout CSS updates ship without a full app restart.
  cache.css = await loadAsset("print/shared/pad.css");
  return cache.css;
}

async function ensureTemplate(tpl: string) {
  // Always reload so pad HTML layout updates ship without a full app restart.
  cache.html[tpl] = await loadAsset(`print/shared/${tpl}.body.html`);
  return cache.html[tpl];
}

async function ensureLocale(locale: string) {
  const key = locale === "bn" ? "bn" : "en";
  if (!cache.locales[key]) {
    cache.locales[key] = await loadJson(`locales/${key}.json`);
  }
  const loc = cache.locales[key] as { labels?: unknown };
  return loc.labels || loc;
}

function ensureHost() {
  let host = document.getElementById("pad-print-host");
  if (host) return host;
  host = document.createElement("div");
  host.id = "pad-print-host";
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;left:-10000px;top:0;width:148mm;background:#fff;z-index:-1;";
  host.dataset.paper = "a5";
  document.body.appendChild(host);

  // Always refresh print CSS so older sessions pick up blank-page fixes.
  let style = document.getElementById("pad-print-style") as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = "pad-print-style";
    document.head.appendChild(style);
  }
  style.textContent = `
    @media screen {
      #pad-print-host { visibility: hidden; pointer-events: none; }
    }
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #fff !important;
        height: auto !important;
        overflow: visible !important;
      }
      /* Hide app chrome — do NOT use visibility:hidden on body * (causes blank PDF pages). */
      body > *:not(#pad-print-host) { display: none !important; }
      #pad-print-host {
        display: block !important;
        position: static !important;
        left: auto !important;
        top: auto !important;
        width: auto !important;
        height: auto !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #fff !important;
        z-index: auto !important;
        visibility: visible !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      #pad-print-host .sheet {
        page-break-after: avoid !important;
        break-after: avoid-page !important;
        margin: 0 !important;
        box-shadow: none !important;
      }
    }
  `;
  return host;
}

export async function renderToHost(payload: ReturnType<typeof buildPayload>) {
  await ensureRenderer();
  const css = await ensureCss();
  let tag = document.getElementById("pad-css-link") as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement("style");
    tag.id = "pad-css-link";
    document.head.appendChild(tag);
  }
  tag.textContent = css;

  const tpl = payload.meta?.templateId || "general";
  const locale = normalizeLocale(payload.meta?.locale || "en");
  const paper = payload.meta?.paper || "a5";
  const html = await ensureTemplate(tpl);
  const labelsEn = await ensureLocale("en");
  const labelsBn = locale === "both" || locale === "bn" ? await ensureLocale("bn") : null;
  const labels = locale === "bn" ? labelsBn : labelsEn;
  const host = ensureHost();
  host.dataset.paper = paper;
  host.style.width = paper === "a4" ? "210mm" : "148mm";
  window.PadRender!.mount(host, html, payload, labels, {
    paper,
    locale,
    labelsBn: locale === "both" ? labelsBn : undefined,
  });
  const sheet = host.querySelector(".sheet") as HTMLElement | null;
  if (sheet) {
    sheet.classList.remove("a4", "a5");
    sheet.classList.add(paper);
  }
  return host;
}

async function waitForPrintAssets(host: HTMLElement, ms = 1200) {
  const imgs = [...host.querySelectorAll("img")].filter((img) => {
    const el = img as HTMLImageElement;
    return !!el.src && !el.complete;
  }) as HTMLImageElement[];
  if (!imgs.length) {
    await new Promise((r) => setTimeout(r, 120));
    return;
  }
  await Promise.race([
    Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          })
      )
    ),
    new Promise((r) => setTimeout(r, ms)),
  ]);
}

export async function printPad(ctx: PadCtx) {
  window.dispatchEvent(new Event("cos:stop-dictation"));
  const payload = buildPayload(ctx);
  // A chamber with a default print profile prints through it; otherwise the classic pad below.
  const profile = await resolveDefaultProfile(ctx.chamber?.id ? String(ctx.chamber.id) : null);
  if (profile) {
    await printWithProfile(profile.config, payload);
    return payload;
  }
  const host = await renderToHost(payload);
  // Ensure A5/A4 page box matches the sheet (QR + footer stay on one page).
  const paper = payload.meta?.paper === "a4" ? "A4" : "A5";
  let pageStyle = document.getElementById("pad-page-style") as HTMLStyleElement | null;
  if (!pageStyle) {
    pageStyle = document.createElement("style");
    pageStyle.id = "pad-page-style";
    document.head.appendChild(pageStyle);
  }
  pageStyle.textContent = `@page { size: ${paper} portrait; margin: 8mm; }`;
  await waitForPrintAssets(host);
  if (window.clinicalOSDesktop?.print) {
    await window.clinicalOSDesktop.print({ printBackground: true });
  } else {
    window.print();
  }
  return payload;
}
