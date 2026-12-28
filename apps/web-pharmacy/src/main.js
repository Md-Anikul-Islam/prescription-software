import { startUpdates } from "../../shared/updates.mjs";
import { formatDuration, formatFrequency } from "./frequency.js";

startUpdates("pharmacy");

/** Read at call time — Electron injects CLINICAL_OS_API_URL after first paint. */
function apiBase() {
  if (typeof window !== "undefined" && window.CLINICAL_OS_API_URL) {
    return String(window.CLINICAL_OS_API_URL).replace(/\/$/, "");
  }
  return String(import.meta.env.VITE_API_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sexLabel(sex) {
  const t = String(sex || "").trim().toLowerCase();
  if (t === "male") return "Male";
  if (t === "female") return "Female";
  if (t === "others" || t === "other") return "Others";
  return sex ? String(sex) : "";
}

function formatWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString();
}

function medTitle(line) {
  const brand = String(line?.brand || "Medicine").trim();
  const strength = String(line?.strength || "").trim();
  if (!strength) return brand;
  if (brand.toLowerCase().includes(strength.toLowerCase())) return brand;
  const num = strength.match(/[\d.]+/)?.[0];
  if (num && new RegExp(`(?:^|\\s)${num.replace(".", "\\.")}(?:\\s|$)`).test(brand)) return brand;
  return `${brand} ${strength}`;
}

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
      el.textContent = "Online · verify API ready";
      el.style.color = "#027a48";
    } catch {
      el.textContent = "Offline · verify API unreachable";
      el.style.color = "#b42318";
    }
  }
  tick();
  setInterval(tick, 8000);
})();

const desktopPanel = typeof window !== "undefined" && !!window.clinicalOSDesktop;
if (desktopPanel) {
  void import("./desktop.js").then(({ mountPharmacyDesktop }) => mountPharmacyDesktop(apiBase));
}

function renderLines(lines) {
  return (lines || [])
    .map((line, i) => {
      const sig = [line.dose, formatFrequency(line.frequency, "both"), formatDuration(line.duration, "both")]
        .filter(Boolean)
        .join(" · ");
      const notes = [line.instructions, line.instructionsBn].filter(Boolean).join(" · ");
      return `<tr>
        <td>${i + 1}</td>
        <td>
          <div class="brand">${escapeHtml(medTitle(line))}</div>
          ${line.generic ? `<div class="generic">${escapeHtml(line.generic)}</div>` : ""}
        </td>
        <td>
          ${sig ? `<div>${escapeHtml(sig)}</div>` : "—"}
          ${notes ? `<div class="note">${escapeHtml(notes)}</div>` : ""}
        </td>
      </tr>`;
    })
    .join("");
}

if (!desktopPanel) {
  document.getElementById("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = String(new FormData(e.target).get("code") || "").trim();
    const err = document.getElementById("err");
    const out = document.getElementById("out");
    err.hidden = true;
    out.hidden = true;
    try {
      const data = await fetch(`${apiBase()}/prescriptions/verify/${encodeURIComponent(code)}`, { cache: "no-store" }).then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).message || "Invalid code");
        return r.json();
      });
      const latest = Boolean(data.valid && data.isLatest);
      const patientBits = [
        data.patient?.ageYears != null ? `${data.patient.ageYears} yrs` : "",
        sexLabel(data.patient?.sex),
        data.patient?.phone || "",
      ]
        .filter(Boolean)
        .join(" · ");
      out.hidden = false;
      out.innerHTML = `
      <div class="banner ${latest ? "ok" : "bad"}">
        ${
          latest
            ? "VALID — latest signed version. Safe to match against the paper or patient copy."
            : `NOT THE LATEST COPY — status ${escapeHtml(data.status || "unknown")}. Do not dispense from a superseded prescription.`
        }
      </div>
      <div class="meta">
        <div><span class="k">Patient</span>${escapeHtml(data.patient?.name || "—")}<div class="muted">${escapeHtml(patientBits || "—")}</div></div>
        <div><span class="k">Doctor</span>${escapeHtml(data.doctor?.fullName || "—")}${
          data.doctor?.bmdcNumber ? `<div class="muted">BMDC ${escapeHtml(data.doctor.bmdcNumber)}</div>` : ""
        }</div>
        <div><span class="k">Chamber</span>${escapeHtml(data.chamber?.name || "—")}${
          data.chamber?.address ? `<div class="muted">${escapeHtml(data.chamber.address)}</div>` : ""
        }</div>
        <div><span class="k">Signed</span>${escapeHtml(formatWhen(data.signedAt) || "—")}<div class="muted">Version ${escapeHtml(data.version || 1)} · code ${escapeHtml(data.verifyCode || code)}</div></div>
      </div>
      ${data.diagnosis ? `<div class="block"><h3>Diagnosis</h3><p>${escapeHtml(data.diagnosis)}</p></div>` : ""}
      ${data.chiefComplaint ? `<div class="block"><h3>Chief complaint</h3><p>${escapeHtml(data.chiefComplaint)}</p></div>` : ""}
      <div class="block">
        <h3>Medicines to dispense</h3>
        <table class="rx">
          <thead><tr><th></th><th>Medicine</th><th>Dose · when · duration</th></tr></thead>
          <tbody>${renderLines(data.lines) || `<tr><td colspan="3" class="muted">No medicine lines on this prescription.</td></tr>`}</tbody>
        </table>
      </div>
      ${
        data.advice || data.adviceBn
          ? `<div class="block"><h3>Advice</h3><p>${escapeHtml([data.advice, data.adviceBn].filter(Boolean).join(" · "))}</p></div>`
          : ""
      }
      ${data.followUpDate ? `<div class="block"><h3>Follow-up</h3><p>${escapeHtml(data.followUpDate)}</p></div>` : ""}
    `;
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });
}
