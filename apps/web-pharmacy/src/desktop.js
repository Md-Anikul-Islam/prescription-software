import "./desktop.css";
import { formatDuration, formatFrequency } from "./frequency.js";

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function text(value) {
  return String(value ?? "").trim();
}

function listText(items) {
  return (Array.isArray(items) ? items : []).map((x) => text(x)).filter(Boolean);
}

function medTitle(line) {
  const brand = text(line?.brand) || "Medicine";
  const strength = text(line?.strength);
  if (!strength) return brand;
  if (brand.toLowerCase().includes(strength.toLowerCase())) return brand;
  const num = strength.match(/[\d.]+/)?.[0];
  if (num && new RegExp(`(?:^|\\s)${num.replace(".", "\\.")}(?:\\s|$)`).test(brand)) return brand;
  return `${brand} ${strength}`;
}

function prettySpecialty(value) {
  const s = text(value);
  if (!s) return "";
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function chip(label, warn = false) {
  if (!label) return "";
  return `<span class="chip${warn ? " warn" : ""}">${escapeHtml(label)}</span>`;
}

function renderResult(data, enteredCode) {
  const latest = !!(data.valid && data.isLatest);
  const signed = data.signedAt ? new Date(data.signedAt).toLocaleString() : "";
  const allergies = listText(data.patient?.allergies);
  const conditions = listText(data.patient?.conditions);
  const demo = [
    data.patient?.ageYears != null ? `${data.patient.ageYears} yrs` : "",
    text(data.patient?.sex),
    data.patient?.weightKg != null ? `${data.patient.weightKg} kg` : "",
    text(data.patient?.bloodGroup),
  ].filter(Boolean);

  const rows = (data.lines || [])
    .map((line, i) => {
      const sig = [text(line.dose), formatFrequency(line.frequency, "both"), formatDuration(line.duration, "both")]
        .filter(Boolean)
        .join(" · ");
      const how = [text(line.instructions), text(line.instructionsBn)].filter(Boolean).join(" · ");
      return `<tr>
        <td>${i + 1}</td>
        <td>
          <div class="brand">${escapeHtml(medTitle(line))}</div>
          ${line.generic ? `<div class="generic">${escapeHtml(line.generic)}</div>` : ""}
        </td>
        <td>${escapeHtml(sig || "—")}</td>
        <td>${escapeHtml(how || "—")}</td>
      </tr>`;
    })
    .join("");

  return `
    <div class="verify-shell">
      <div class="status-banner${latest ? "" : " bad"}">
        <div>
          <strong>${latest ? "Valid — latest signed prescription" : `Not current · ${escapeHtml(data.status || "unknown")}`}</strong>
          <p class="muted-line">Version ${escapeHtml(data.version || "—")} · signed ${escapeHtml(signed || "—")}</p>
        </div>
        <div class="desk-actions">
          <button type="button" id="btn-print" class="secondary">Print check</button>
        </div>
      </div>

      <div class="info-grid">
        <section class="panel">
          <p class="k">Patient</p>
          <p class="who">${escapeHtml(data.patient?.name || "—")}${
            data.patient?.nameBn ? ` · ${escapeHtml(data.patient.nameBn)}` : ""
          }</p>
          <div class="chips">${demo.map((item) => chip(item)).join("")}</div>
          ${
            allergies.length
              ? `<div class="allergy-box"><strong>Allergies:</strong> ${escapeHtml(allergies.join(", "))}</div>`
              : `<p class="muted-line">No allergies recorded</p>`
          }
          ${
            conditions.length
              ? `<p class="muted-line">Conditions: ${escapeHtml(conditions.join(", "))}</p>`
              : ""
          }
        </section>
        <section class="panel">
          <p class="k">Prescriber</p>
          <p class="who">${escapeHtml(data.doctor?.fullName || "Doctor")}</p>
          <p class="muted-line">${escapeHtml(
            [data.doctor?.bmdcNumber ? `BMDC ${data.doctor.bmdcNumber}` : "", prettySpecialty(data.doctor?.specialty)]
              .filter(Boolean)
              .join(" · ")
          )}</p>
          <p class="muted-line">${escapeHtml(data.chamber?.name || "Chamber not recorded")}</p>
          ${data.chamber?.address ? `<p class="muted-line">${escapeHtml(data.chamber.address)}</p>` : ""}
          <p class="muted-line">${escapeHtml([data.chamber?.phone, data.chamber?.hours].filter(Boolean).join(" · "))}</p>
          <p class="k" style="margin-top:10px">Verify code</p>
          <div class="code">${escapeHtml(data.verifyCode || enteredCode || "—")}</div>
        </section>
      </div>

      <section class="panel">
        <h3>Clinical notes</h3>
        <p><strong>Complaint:</strong> ${escapeHtml(data.chiefComplaint || "—")}</p>
        <p><strong>Diagnosis:</strong> ${escapeHtml(data.diagnosis || "—")}</p>
        <p><strong>Advice:</strong> ${escapeHtml(data.advice || "—")}</p>
        ${data.adviceBn ? `<p><strong>পরামর্শ:</strong> ${escapeHtml(data.adviceBn)}</p>` : ""}
        <p><strong>Follow-up:</strong> ${escapeHtml(data.followUpDate || "—")}</p>
      </section>

      <section class="panel">
        <h3>Dispense list</h3>
        <table class="dispense">
          <thead>
            <tr><th>#</th><th>Medicine</th><th>Dose / duration</th><th>Instructions</th></tr>
          </thead>
          <tbody>${rows || `<tr><td colspan="4">No medicine lines.</td></tr>`}</tbody>
        </table>
      </section>
    </div>
  `;
}

export function mountPharmacyDesktop(apiBase) {
  document.body.classList.add("cos-desktop");
  document.title = "Clinical OS — Pharmacy verify";

  const lookup = document.querySelector("main > .card");
  if (lookup) {
    lookup.classList.add("lookup");
    const title = lookup.querySelector("h1");
    if (title) title.textContent = "Check a prescription";
  }

  const top = document.createElement("header");
  top.className = "desk-top";
  top.innerHTML = `
    <div>
      <p class="desk-kicker">Clinical OS desktop</p>
      <h1>Pharmacy verification</h1>
      <p class="muted">Confirm the latest signed copy, patient identity, allergies, and the full dispense list.</p>
    </div>
  `;
  document.querySelector("main")?.prepend(top);

  document.querySelectorAll("body > div").forEach((el) => {
    if (el.style.position === "fixed") el.classList.add("sync-badge");
  });

  const form = document.getElementById("form");
  const err = document.getElementById("err");
  const out = document.getElementById("out");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = String(new FormData(e.target).get("code") || "").trim();
    err.hidden = true;
    out.hidden = true;
    try {
      const data = await fetch(`${apiBase()}/prescriptions/verify/${encodeURIComponent(code)}`, { cache: "no-store" }).then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).message || "Invalid code");
        return r.json();
      });
      out.hidden = false;
      out.innerHTML = renderResult(data, code.toUpperCase());
      document.getElementById("btn-print")?.addEventListener("click", () => {
        const api = window.clinicalOSDesktop;
        if (api?.print) api.print({ printBackground: true });
        else window.print();
      });
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });
}
