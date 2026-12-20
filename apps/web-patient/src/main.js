import { downloadPrescriptionPdf } from "./pdf.js";
import { formatDuration, formatFrequency } from "./frequency.js";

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

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderRx(rx) {
  currentRx = rx;
  const box = document.getElementById("rx");
  box.hidden = false;
  box.innerHTML = `
    <div class="rx-actions">
      <button type="button" id="btn-pdf">Download PDF</button>
      <button type="button" id="btn-print" class="secondary">Print</button>
    </div>
    <h2 style="margin-top:12px">${escapeHtml(rx.patient.name)}</h2>
    <p class="muted">${escapeHtml(rx.patient.ageYears || "?")} yrs · ${escapeHtml(rx.patient.sex || "")}</p>
    <p><strong>Doctor:</strong> ${escapeHtml(rx.doctor.fullName)}${
      rx.doctor.bmdcNumber ? ` (${escapeHtml(rx.doctor.bmdcNumber)})` : ""
    }</p>
    ${rx.chamber ? `<p><strong>Chamber:</strong> ${escapeHtml(rx.chamber.name)}</p>` : ""}
    ${rx.diagnosis ? `<p><strong>Diagnosis:</strong> ${escapeHtml(rx.diagnosis)}</p>` : ""}
    <h3>Medicines</h3>
    ${rx.lines
      .map(
        (l) => `<div class="med">
        <strong>${escapeHtml(l.brand)}</strong> ${escapeHtml(l.strength || "")}<br/>
        <span class="muted">${escapeHtml(l.generic || "")}</span><br/>
        ${escapeHtml(
          [l.dose, formatFrequency(l.frequency, "both"), formatDuration(l.duration, "both")]
            .filter(Boolean)
            .join(" · ")
        )}
        ${l.instructions ? `<div>${escapeHtml(l.instructions)}</div>` : ""}
      </div>`
      )
      .join("")}
    ${rx.advice ? `<p><strong>Advice:</strong> ${escapeHtml(rx.advice)}</p>` : ""}
    <div class="verify-box">
      <div class="k">Show this code at the pharmacy</div>
      <div class="code">${escapeHtml(rx.verifyCode || "—")}</div>
      <p class="muted" style="margin:8px 0 0">
        Pharmacist opens the Pharmacy panel and enters this verify code — no login required.
      </p>
    </div>
    <p class="muted">Signed ${
      rx.signedAt ? escapeHtml(new Date(rx.signedAt).toLocaleString()) : ""
    } · v${escapeHtml(rx.version)}</p>
  `;

  document.getElementById("btn-pdf").addEventListener("click", () => {
    try {
      downloadPrescriptionPdf(currentRx);
    } catch (ex) {
      const err = document.getElementById("err");
      err.textContent = ex.message || "PDF download failed";
      err.hidden = false;
    }
  });
  document.getElementById("btn-print").addEventListener("click", () => window.print());
}

if (!desktopPanel) document.getElementById("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const token = new FormData(e.target).get("token");
  const err = document.getElementById("err");
  const box = document.getElementById("rx");
  err.hidden = true;
  box.hidden = true;
  currentRx = null;
  try {
    const rx = await fetch(`${apiBase()}/prescriptions/share/${encodeURIComponent(token)}`).then(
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

// Auto-open when token is in the query string
if (!desktopPanel && preset) {
  document.getElementById("form").requestSubmit();
}
