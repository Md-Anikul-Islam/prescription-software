import { formatDuration, formatFrequency } from "./frequency.js";

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function paperSize(rx) {
  return String(rx?.chamber?.paperDefault || "a5").toLowerCase() === "a4" ? "a4" : "a5";
}

export function accentColor(rx) {
  const raw = String(rx?.chamber?.padAccent || "#0b5f4b").trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw) ? raw : "#0b5f4b";
}

function sexLabel(sex) {
  const t = String(sex || "").trim().toLowerCase();
  if (t === "male") return "Male";
  if (t === "female") return "Female";
  if (t === "others" || t === "other") return "Others";
  return sex ? String(sex) : "";
}

function itemLine(item) {
  if (!item) return "";
  if (typeof item === "string") return item.trim();
  const bits = [item.label, item.value, item.note].filter((x) => String(x || "").trim());
  if (item.duration?.value) bits.splice(1, 0, `${item.duration.value} ${item.duration.unit || ""}`.trim());
  if (item.side) bits.push(item.side);
  return bits.join(" · ");
}

function listFrom(items) {
  return (Array.isArray(items) ? items : []).map(itemLine).filter(Boolean);
}

export function clinicalSections(rx) {
  const content = rx?.content && Number(rx.content.schemaVersion) === 2 ? rx.content : null;
  const sections = [];

  const cc = content?.cc?.length ? listFrom(content.cc) : rx.chiefComplaint ? [rx.chiefComplaint] : [];
  if (cc.length) sections.push({ title: "Chief complaint", lines: cc });

  const hx = content?.hx?.length ? listFrom(content.hx) : [];
  if (hx.length) sections.push({ title: "History", lines: hx });

  const oe = [];
  if (content?.oe?.vitals) {
    const vitals = Object.entries(content.oe.vitals)
      .filter(([, v]) => String(v || "").trim())
      .map(([k, v]) => `${k}: ${v}`);
    oe.push(...vitals);
  }
  if (content?.oe?.findings?.length) oe.push(...listFrom(content.oe.findings));
  if (oe.length) sections.push({ title: "On examination", lines: oe });

  const inv = content?.inv?.length
    ? content.inv
        .map((row) => {
          const bits = [row.label];
          if (row.mode === "report" && row.value) bits.push(`${row.value}${row.unit ? ` ${row.unit}` : ""}`);
          else if (row.mode) bits.push(row.mode);
          if (row.note) bits.push(row.note);
          return bits.filter(Boolean).join(" · ");
        })
        .filter(Boolean)
    : [];
  if (inv.length) sections.push({ title: "Investigation", lines: inv });

  const dx = content?.dx?.length ? listFrom(content.dx) : rx.diagnosis ? [rx.diagnosis] : [];
  if (dx.length) sections.push({ title: "Diagnosis", lines: dx });

  const plan = content?.plan?.length ? listFrom(content.plan) : [];
  if (plan.length) sections.push({ title: "Treatment plan", lines: plan });

  return sections;
}

export function adviceLines(rx) {
  const content = rx?.content && Number(rx.content.schemaVersion) === 2 ? rx.content : null;
  const fromContent = (content?.adv || [])
    .map((row) => {
      const en = [row.label, row.note].filter(Boolean).join(" — ");
      const bn = row.labelBn || "";
      return { en, bn };
    })
    .filter((row) => row.en || row.bn);
  if (fromContent.length) return fromContent;
  const lines = [];
  if (rx.advice) lines.push({ en: rx.advice, bn: rx.adviceBn || "" });
  else if (rx.adviceBn) lines.push({ en: "", bn: rx.adviceBn });
  return lines;
}

export function followUpText(rx) {
  const content = rx?.content && Number(rx.content.schemaVersion) === 2 ? rx.content : null;
  if (content?.fu) {
    const bits = [];
    if (content.fu.date) bits.push(content.fu.date);
    else if (content.fu.days) bits.push(`${content.fu.days} days`);
    if (content.fu.texts?.length) bits.push(...content.fu.texts);
    if (bits.length) return bits.join(" · ");
  }
  return rx.followUpDate || "";
}

export function medicineSig(line) {
  return [line.dose, formatFrequency(line.frequency, "both"), formatDuration(line.duration, "both")]
    .filter(Boolean)
    .join(" · ");
}

export function formatWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString();
}

export function patientMeta(patient) {
  return [
    patient?.ageYears != null ? `${patient.ageYears} yrs` : "",
    sexLabel(patient?.sex),
    patient?.phone || "",
  ]
    .filter(Boolean)
    .join(" · ");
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

export function renderMedicineRows(lines) {
  return (lines || [])
    .map((line, i) => {
      const sig = medicineSig(line);
      const notes = [line.instructions, line.instructionsBn].filter(Boolean).join(" · ");
      return `<tr>
        <td class="num">${i + 1}</td>
        <td>
          <div class="brand">${escapeHtml(medTitle(line))}</div>
          ${line.generic ? `<div class="generic">${escapeHtml(line.generic)}</div>` : ""}
        </td>
        <td>
          ${sig ? `<div>${escapeHtml(sig)}</div>` : ""}
          ${notes ? `<div class="note">${escapeHtml(notes)}</div>` : ""}
        </td>
      </tr>`;
    })
    .join("");
}

export function renderClinicalHtml(rx) {
  return clinicalSections(rx)
    .map(
      (section) => `<section class="block">
        <h3>${escapeHtml(section.title)}</h3>
        <ul>${section.lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>
      </section>`
    )
    .join("");
}

export function renderAdviceHtml(rx) {
  const rows = adviceLines(rx);
  if (!rows.length) return "";
  return `<section class="block">
    <h3>Advice</h3>
    <ul>${rows
      .map((row) => {
        const text = [row.en, row.bn].filter(Boolean).join(" · ");
        return `<li>${escapeHtml(text)}</li>`;
      })
      .join("")}</ul>
  </section>`;
}
