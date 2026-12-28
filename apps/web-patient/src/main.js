import { startUpdates } from "../../shared/updates.mjs";
import { downloadPrescriptionPdf } from "./pdf.js";

startUpdates("patient");
import {
  accentColor,
  escapeHtml,
  followUpText,
  formatWhen,
  paperSize,
  patientMeta,
  renderAdviceHtml,
  renderClinicalHtml,
  renderMedicineRows,
} from "./rx-view.js";

/** Read at call time — Electron injects CLINICAL_OS_API_URL after first paint. */
function apiBase() {
  if (typeof window !== "undefined" && window.CLINICAL_OS_API_URL) {
    return String(window.CLINICAL_OS_API_URL).replace(/\/$/, "");
  }
  return String(import.meta.env.VITE_API_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
}

let currentRx = null;

(function syncBadge() {
  const el = document.createElement("div");
  el.id = "status-badge";
  el.style.cssText =
    "position:fixed;bottom:12px;right:12px;background:#fff;border:1px solid #d7e2dd;padding:8px 12px;border-radius:8px;font-size:12px;font-weight:600;z-index:50";
  document.body.appendChild(el);
  async function tick() {
    try {
      await fetch(`${apiBase()}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => {
        if (!r.ok) throw new Error("down");
      });
      el.textContent = "Online · server reachable";
      el.style.color = "#027a48";
    } catch {
      el.textContent = "Offline · cannot load Rx from server";
      el.style.color = "#b42318";
    }
  }
  tick();
  setInterval(tick, 8000);
})();

const params = new URLSearchParams(location.search);
const preset = params.get("token");
if (preset) document.querySelector('[name="token"]').value = preset;

const desktopPanel = typeof window !== "undefined" && !!window.clinicalOSDesktop;
if (desktopPanel) {
  void import("./desktop.js").then(({ mountPatientDesktop }) => mountPatientDesktop(apiBase));
}

const pdfBtn = document.getElementById("btn-pdf");
const printBtn = document.getElementById("btn-print");
const sheet = document.getElementById("rx");

function setActionsEnabled(on) {
  if (!pdfBtn || !printBtn) return;
  pdfBtn.disabled = !on;
  printBtn.disabled = !on;
}

function setPageSize(rx) {
  const paper = paperSize(rx);
  let style = document.getElementById("print-page-size");
  if (!style) {
    style = document.createElement("style");
    style.id = "print-page-size";
    document.head.appendChild(style);
  }
  style.textContent = `@page { size: ${paper === "a4" ? "A4" : "A5"} portrait; margin: 8mm; }`;
}

function safeLogo(url) {
  const s = String(url || "").trim();
  if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s)) return s;
  return "";
}

function renderRx(rx) {
  currentRx = rx;
  const paper = paperSize(rx);
  sheet.hidden = false;
  sheet.className = `sheet open ${paper}`;
  sheet.style.setProperty("--pad-accent", accentColor(rx));
  setPageSize(rx);

  const followUp = followUpText(rx);
  const logoUrl = safeLogo(rx.chamber?.logoUrl);
  const logo = logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="" />` : "";

  sheet.innerHTML = `
    <header class="pad-header">
      ${logo}
      <div>
        <h2 class="chamber-name">${escapeHtml(rx.chamber?.name || "Clinical OS")}</h2>
        ${rx.chamber?.address ? `<div class="muted">${escapeHtml(rx.chamber.address)}</div>` : ""}
        ${rx.chamber?.phone ? `<div class="muted">${escapeHtml(rx.chamber.phone)}</div>` : ""}
        <p class="doctor-line">${escapeHtml(rx.doctor?.fullName || "Doctor")}${
          rx.doctor?.bmdcNumber ? ` · BMDC ${escapeHtml(rx.doctor.bmdcNumber)}` : ""
        }</p>
      </div>
    </header>
    <div class="patient-strip">
      <div><span class="k">Patient</span>${escapeHtml(rx.patient?.name || "—")}</div>
      <div><span class="k">Details</span>${escapeHtml(patientMeta(rx.patient) || "—")}</div>
      <div><span class="k">Signed</span>${escapeHtml(formatWhen(rx.signedAt) || "—")}<div class="muted">Version ${escapeHtml(rx.version || 1)}</div></div>
    </div>
    <div class="pad-body">
      <div>
        ${renderClinicalHtml(rx) || `<section class="block"><h3>Clinical notes</h3><p class="muted">No extra clinical notes on this prescription.</p></section>`}
        ${renderAdviceHtml(rx)}
        ${followUp ? `<section class="block"><h3>Follow-up</h3><p>${escapeHtml(followUp)}</p></section>` : ""}
      </div>
      <div>
        <section class="block">
          <h3>Medicines</h3>
          <table class="rx">
            <thead><tr><th></th><th>Medicine</th><th>How to take</th></tr></thead>
            <tbody>${renderMedicineRows(rx.lines) || `<tr><td colspan="3" class="muted">No medicines listed.</td></tr>`}</tbody>
          </table>
        </section>
      </div>
    </div>
    <div class="verify-box">
      <div class="k">Show this code at the pharmacy</div>
      <div class="code">${escapeHtml(rx.verifyCode || "—")}</div>
      <p class="muted" style="margin:8px 0 0">
        The pharmacist enters this verify code on the Pharmacy panel. No login is required.
      </p>
    </div>
    <footer class="pad-footer">
      Keep this prescription for your records. Take medicines only as written. Assistive clinical software — the registered doctor remains responsible for the prescription.
    </footer>
  `;
  setActionsEnabled(true);
}

if (!desktopPanel) {
  pdfBtn.addEventListener("click", async () => {
    if (!currentRx) return;
    const err = document.getElementById("err");
    err.hidden = true;
    pdfBtn.disabled = true;
    pdfBtn.textContent = "Preparing PDF…";
    try {
      await downloadPrescriptionPdf(currentRx, sheet);
    } catch (ex) {
      err.textContent = ex.message || "PDF download failed";
      err.hidden = false;
    } finally {
      pdfBtn.textContent = "Download PDF";
      pdfBtn.disabled = !currentRx;
    }
  });

  printBtn.addEventListener("click", () => {
    if (!currentRx) return;
    window.print();
  });

  document.getElementById("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const token = new FormData(e.target).get("token");
    const err = document.getElementById("err");
    err.hidden = true;
    sheet.hidden = true;
    sheet.classList.remove("open");
    currentRx = null;
    setActionsEnabled(false);
    try {
      const rx = await fetch(`${apiBase()}/prescriptions/share/${encodeURIComponent(token)}`, { cache: "no-store" }).then(
        async (r) => {
          if (!r.ok) throw new Error((await r.json()).message || "Not found");
          return r.json();
        }
      );
      renderRx(rx);
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });

  if (preset) {
    document.getElementById("form").requestSubmit();
  }
}
