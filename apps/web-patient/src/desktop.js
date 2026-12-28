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
  const s = String(value ?? "").trim();
  return s;
}

function listText(items) {
  return (Array.isArray(items) ? items : []).map((x) => text(x)).filter(Boolean);
}

function labelsFrom(items, key = "label") {
  return (Array.isArray(items) ? items : [])
    .map((item) => {
      if (!item || typeof item !== "object") return text(item);
      const label = text(item[key] || item.labelBn || item.name);
      const note = text(item.note || item.value);
      return [label, note].filter(Boolean).join(" — ");
    })
    .filter(Boolean);
}

function contentOf(rx) {
  const c = rx?.content;
  return c && typeof c === "object" && c.schemaVersion === 2 ? c : null;
}

function safeLogo(url) {
  const s = text(url);
  if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s)) return s;
  return "";
}

function paperOf(rx) {
  return String(rx?.chamber?.paperDefault || "a5").toLowerCase() === "a4" ? "a4" : "a5";
}

function fileName(rx) {
  const safe = String(rx?.patient?.name || "prescription")
    .replace(/[^\w\-]+/g, "_")
    .slice(0, 40);
  const stamp = String(rx?.signedAt || new Date().toISOString()).slice(0, 10);
  return `ClinicalOS-Rx-${safe}-${stamp}.pdf`;
}

function ensurePageStyle(paper) {
  let tag = document.getElementById("desk-page-style");
  if (!tag) {
    tag = document.createElement("style");
    tag.id = "desk-page-style";
    document.head.appendChild(tag);
  }
  const size = paper === "a4" ? "A4" : "A5";
  tag.textContent = `@page { size: ${size} portrait; margin: 8mm; }`;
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

function block(label, body, wide = false) {
  if (!body) return "";
  return `<section class="rx-block${wide ? " wide" : ""}"><p class="rx-label">${escapeHtml(label)}</p><p>${body}</p></section>`;
}

function vitalsText(content) {
  const vitals = content?.oe?.vitals;
  if (!vitals || typeof vitals !== "object") return "";
  const names = {
    bp: "BP",
    pulse: "Pulse",
    temp: "Temp",
    spo2: "SpO2",
    rr: "RR",
    rbs: "RBS",
    weight: "Weight",
    height: "Height",
    bmi: "BMI",
  };
  return Object.entries(names)
    .map(([key, label]) => (text(vitals[key]) ? `${label} ${text(vitals[key])}` : ""))
    .filter(Boolean)
    .join(" · ");
}

function renderSheet(rx) {
  const content = contentOf(rx);
  const paper = paperOf(rx);
  const accent = text(rx.chamber?.padAccent) || "#0b5f4b";
  const logo = safeLogo(rx.chamber?.logoUrl);
  const signed = rx.signedAt ? new Date(rx.signedAt).toLocaleString() : "";
  const cc =
    text(rx.chiefComplaint) ||
    labelsFrom(content?.cc).join("; ");
  const dx =
    text(rx.diagnosis) ||
    labelsFrom(content?.dx).join("; ");
  const hx = labelsFrom(content?.hx).join("; ");
  const inv = (content?.inv || [])
    .map((item) => {
      const bits = [text(item.label), text(item.value) && `${item.value}${item.unit ? ` ${item.unit}` : ""}`, text(item.date)];
      return bits.filter(Boolean).join(" · ");
    })
    .filter(Boolean)
    .join("; ");
  const findings = labelsFrom(content?.oe?.findings).join("; ");
  const plan = labelsFrom(content?.plan).join("; ");
  const advice =
    text(rx.advice) ||
    labelsFrom(content?.adv).join("; ");
  const adviceBn =
    text(rx.adviceBn) ||
    (content?.adv || []).map((item) => text(item.labelBn)).filter(Boolean).join("; ");
  const follow =
    text(rx.followUpDate) ||
    text(content?.fu?.date) ||
    listText(content?.fu?.texts).join("; ");
  const allergies = listText(rx.patient?.allergies);
  const conditions = listText(rx.patient?.conditions);

  const demo = [
    rx.patient?.ageYears != null ? `${rx.patient.ageYears} yrs` : "",
    text(rx.patient?.sex),
    rx.patient?.weightKg != null ? `${rx.patient.weightKg} kg` : "",
    rx.patient?.heightCm != null ? `${rx.patient.heightCm} cm` : "",
    text(rx.patient?.bloodGroup),
  ].filter(Boolean);

  const meds = (rx.lines || [])
    .map((line, i) => {
      const sig = [
        text(line.dose),
        formatFrequency(line.frequency, "both"),
        formatDuration(line.duration, "both"),
      ]
        .filter(Boolean)
        .join(" · ");
      const how = [text(line.instructions), text(line.instructionsBn)].filter(Boolean).join(" · ");
      return `<tr>
        <td>${i + 1}</td>
        <td>
          <div class="brand">${escapeHtml(medTitle(line))}</div>
          ${line.generic ? `<div class="generic">${escapeHtml(line.generic)}</div>` : ""}
        </td>
        <td>${escapeHtml(sig || "—")}${how ? `<div class="generic">${escapeHtml(how)}</div>` : ""}</td>
      </tr>`;
    })
    .join("");

  return `
    <div class="desk-toolbar">
      <p class="hint">Print or download this pad. Show the verify code at the pharmacy.</p>
      <div class="desk-actions">
        <button type="button" id="desk-btn-pdf">Download PDF</button>
        <button type="button" id="desk-btn-print" class="secondary">Print</button>
      </div>
    </div>
    <article class="rx-sheet ${paper}" style="--pad:${escapeHtml(accent)}">
      <header class="rx-head${logo ? " has-logo" : ""}">
        ${logo ? `<img class="rx-logo" src="${escapeHtml(logo)}" alt="" />` : ""}
        <div>
          <h2 class="rx-chamber">${escapeHtml(rx.chamber?.name || "Clinical OS")}</h2>
          ${rx.chamber?.address ? `<p class="rx-meta">${escapeHtml(rx.chamber.address)}</p>` : ""}
          <p class="rx-meta">${escapeHtml([rx.chamber?.phone, rx.chamber?.hours].filter(Boolean).join(" · "))}</p>
          <p class="rx-doc"><strong>${escapeHtml(rx.doctor?.fullName || "Doctor")}</strong>
            ${rx.doctor?.bmdcNumber ? ` · BMDC ${escapeHtml(rx.doctor.bmdcNumber)}` : ""}
            ${prettySpecialty(rx.doctor?.specialty) ? ` · ${escapeHtml(prettySpecialty(rx.doctor.specialty))}` : ""}</p>
        </div>
        <div class="rx-stamp">
          <div>${escapeHtml(signed || "Signed")}</div>
          <div class="ver">v${escapeHtml(rx.version || 1)}</div>
        </div>
      </header>

      <section class="rx-patient">
        <div>
          <p class="name">${escapeHtml(rx.patient?.name || "Patient")}${
            rx.patient?.nameBn ? ` · ${escapeHtml(rx.patient.nameBn)}` : ""
          }</p>
          <div class="rx-chips">
            ${demo.map((item) => chip(item)).join("")}
            ${rx.patient?.phone ? chip(rx.patient.phone) : ""}
          </div>
          ${rx.patient?.address ? `<p class="rx-meta">${escapeHtml(rx.patient.address)}</p>` : ""}
        </div>
        <div>
          ${
            allergies.length
              ? `<p class="rx-label">Allergies</p><div class="rx-chips">${allergies
                  .map((a) => chip(a, true))
                  .join("")}</div>`
              : `<p class="rx-label">Allergies</p><p class="rx-meta">None recorded</p>`
          }
          ${
            conditions.length
              ? `<p class="rx-label" style="margin-top:8px">Conditions</p><div class="rx-chips">${conditions
                  .map((c) => chip(c))
                  .join("")}</div>`
              : ""
          }
        </div>
      </section>

      <div class="rx-grid">
        ${block("Chief complaint", escapeHtml(cc), true)}
        ${block("Diagnosis", escapeHtml(dx), true)}
        ${block("History", escapeHtml(hx), true)}
        ${block("Examination", escapeHtml([vitalsText(content), findings].filter(Boolean).join(" · ")), true)}
        ${block("Investigations", escapeHtml(inv), true)}
      </div>

      <section class="rx-block wide" style="margin-top:10px">
        <p class="rx-label">Medicines</p>
        <table class="rx-meds">
          <thead><tr><th>#</th><th>Medicine</th><th>How to take</th></tr></thead>
          <tbody>${meds || `<tr><td colspan="3">No medicines on this prescription.</td></tr>`}</tbody>
        </table>
      </section>

      <div class="rx-grid">
        ${block("Advice", escapeHtml(advice), !adviceBn)}
        ${block("পরামর্শ", escapeHtml(adviceBn))}
        ${block("Plan", escapeHtml(plan))}
        ${block("Follow-up", escapeHtml(follow))}
      </div>

      <footer class="rx-foot">
        <div>
          <p class="rx-label">Pharmacy verify code</p>
          <div class="verify-code">${escapeHtml(rx.verifyCode || "—")}</div>
          <p class="status-line">Give this code at the pharmacy counter. The pharmacist can check that this is the latest signed copy.</p>
        </div>
        <div class="rx-stamp">
          <div>Clinical OS</div>
          <div>Patient copy</div>
        </div>
      </footer>
    </article>
  `;
}

async function readyToPrint() {
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      /* print with fallback fonts */
    }
  }
}

async function printPad() {
  await readyToPrint();
  const api = window.clinicalOSDesktop;
  if (api?.print) {
    await api.print({ printBackground: true });
    return;
  }
  window.print();
}

async function downloadPad(rx) {
  await readyToPrint();
  const api = window.clinicalOSDesktop;
  const paper = paperOf(rx) === "a4" ? "A4" : "A5";
  if (!api?.savePdf) {
    await printPad();
    return;
  }
  const result = await api.savePdf({ defaultFileName: fileName(rx), pageSize: paper });
  if (result?.canceled) return;
  if (!result?.ok) throw new Error(result?.error || "PDF download failed");
}

export function mountPatientDesktop(apiBase) {
  document.body.classList.add("cos-desktop");
  document.title = "Clinical OS — Patient prescription";

  const lookup = document.querySelector("main > .toolbar, main > .card");
  if (lookup) {
    lookup.classList.add("lookup");
    const title = lookup.querySelector("h1");
    const lead = lookup.querySelector("p.muted");
    if (title) title.textContent = "Open a prescription";
    if (lead) lead.textContent = "Enter the share token from the clinic SMS, WhatsApp, or printed pad.";
  }

  const top = document.createElement("header");
  top.className = "desk-top";
  top.innerHTML = `
    <div>
      <p class="desk-kicker">Clinical OS desktop</p>
      <h1>Your prescription</h1>
      <p class="muted">Chamber letterhead, medicines, advice, and the pharmacy code — ready to print or save.</p>
    </div>
  `;
  document.querySelector("main")?.prepend(top);

  document.querySelectorAll("body > div").forEach((el) => {
    if (el.style.position === "fixed") el.classList.add("sync-badge");
  });

  let currentRx = null;
  const form = document.getElementById("form");
  const err = document.getElementById("err");
  const box = document.getElementById("rx");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const token = new FormData(e.target).get("token");
    err.hidden = true;
    box.hidden = true;
    currentRx = null;
    try {
      const rx = await fetch(`${apiBase()}/prescriptions/share/${encodeURIComponent(token)}`, { cache: "no-store" }).then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).message || "Not found");
        return r.json();
      });
      currentRx = rx;
      const paper = paperOf(rx);
      document.body.classList.toggle("paper-a4", paper === "a4");
      ensurePageStyle(paper);
      box.hidden = false;
      box.classList.add("open");
      box.innerHTML = renderSheet(rx);
      box.querySelector("#desk-btn-print")?.addEventListener("click", () => {
        printPad().catch((ex) => {
          err.textContent = ex.message || "Print failed";
          err.hidden = false;
        });
      });
      box.querySelector("#desk-btn-pdf")?.addEventListener("click", () => {
        downloadPad(currentRx).catch((ex) => {
          err.textContent = ex.message || "PDF download failed";
          err.hidden = false;
        });
      });
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    }
  });

  const preset = new URLSearchParams(location.search).get("token");
  if (preset) {
    const input = document.querySelector('[name="token"]');
    if (input) input.value = preset;
    form?.requestSubmit();
  }
}
