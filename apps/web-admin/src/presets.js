/**
 * Clinical presets (platform admin).
 *
 * Upload preset JSON lists (one file, or a whole `preset/` folder), then edit
 * each term's score and visibility. Doctors download the active terms into
 * their browser (IndexedDB) and get suggestions ranked by these scores.
 *
 * Uploads merge: new names are added, existing scores are kept unless
 * "overwrite scores" is ticked, and nothing is deleted.
 */

import { renderDoctorScores } from "./doctor-scores.js";

const SECTION_FOLDERS = {
  chief_complaints: "cc",
  history: "hx",
  on_examination: "oe",
  investigation: "inv",
  diagnosis: "dx",
  treatment_plan: "plan",
  physiotherapy: "physio",
  advices: "adv",
  followup_remarks: "fu",
  medicine_remarks: "rxnote",
};

/** Keep each import request under the API's 4 MB JSON limit. */
const BATCH_BYTES = 2.5 * 1024 * 1024;
const MAX_SCORE = 100;

const ui = {
  section: "",
  specialty: "*",
  q: "",
  active: "all",
  sort: "score",
  page: 1,
  take: 50,
  tab: "terms",
  groupSection: "",
  groupSpecialty: "*",
  doseQ: "",
  doseActive: "all",
  dosePage: 1,
  doseTake: 50,
};

let summaryCache = null;

/**
 * @param {{ api: Function, escHtml: Function, asPage: Function, pagerHtml: Function, isSuper: boolean }} ctx
 */
export async function renderPresets(ctx) {
  const el = document.getElementById("view-presets");
  const { escHtml: esc } = ctx;
  try {
    summaryCache = await ctx.api("/admin/presets/summary");
  } catch (err) {
    el.innerHTML = `<div class="bar"><h2>Clinical presets</h2></div><p class="error">${esc(err.message)}</p>`;
    return;
  }
  const s = summaryCache;
  el.innerHTML = `
    <div class="bar">
      <h2>Clinical presets</h2>
      <p class="muted small">Lists doctors pick from in each prescription section. Higher score shows first (0–${MAX_SCORE}). Doctors' browsers pick up changes on their next sign-in or within 6 hours.</p>
    </div>
    <div class="stats">
      <div class="stat"><div class="k">Terms</div><div class="v">${s.total.toLocaleString()}</div></div>
      <div class="stat"><div class="k">Specialties</div><div class="v">${s.specialties.length}</div></div>
      <div class="stat"><div class="k">Advice sets</div><div class="v">${s.groups}</div></div>
    </div>
    <div class="card">
      <strong>By section</strong>
      <div class="preset-sections">
        ${s.sections
          .map(
            (x) => `<button type="button" class="preset-sec ${ui.section === x.section ? "on" : ""}" data-sec="${esc(x.section)}">
              <span>${esc(x.label)}</span>
              <b>${x.active.toLocaleString()}</b>
              <small class="muted">${x.specialties} specialt${x.specialties === 1 ? "y" : "ies"}${x.inactive ? ` · ${x.inactive} hidden` : ""}</small>
            </button>`
          )
          .join("")}
      </div>
    </div>
    ${importCardHtml(ctx)}
    <div class="card list-panel">
      <div class="preset-tabs">
        <button type="button" class="${ui.tab === "terms" ? "" : "secondary"}" data-tab="terms">Terms</button>
        <button type="button" class="${ui.tab === "groups" ? "" : "secondary"}" data-tab="groups">Groups</button>
        <button type="button" class="${ui.tab === "dose" ? "" : "secondary"}" data-tab="dose">Dose rules</button>
        <button type="button" class="${ui.tab === "doctor" ? "" : "secondary"}" data-tab="doctor">Doctor pin / boost</button>
        <button type="button" class="${ui.tab === "settings" ? "" : "secondary"}" data-tab="settings">Settings</button>
      </div>
      <div id="preset-list"></div>
    </div>`;

  el.querySelectorAll("[data-sec]").forEach((b) =>
    b.addEventListener("click", () => {
      ui.section = ui.section === b.dataset.sec ? "" : b.dataset.sec;
      ui.page = 1;
      ui.tab = "terms";
      void renderPresets(ctx);
    })
  );
  el.querySelectorAll("[data-tab]").forEach((b) =>
    b.addEventListener("click", () => {
      ui.tab = b.dataset.tab;
      void renderPresets(ctx);
    })
  );
  bindImport(el, ctx);
  if (ui.tab === "groups") await renderGroups(ctx);
  else if (ui.tab === "dose") await renderDoseRules(ctx);
  else if (ui.tab === "settings") await renderSettings(ctx);
  else if (ui.tab === "doctor") await renderDoctorScores(ctx, document.getElementById("preset-list"));
  else await renderTerms(ctx);
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function sectionOptions(esc, selected, withAll) {
  const opts = (summaryCache?.sections || []).map(
    (x) => `<option value="${esc(x.section)}" ${selected === x.section ? "selected" : ""}>${esc(x.label)}</option>`
  );
  return (withAll ? [`<option value="" ${!selected ? "selected" : ""}>All sections</option>`] : []).concat(opts).join("");
}

function specialtyOptions(esc, selected) {
  const list = summaryCache?.specialties || [];
  return [
    `<option value="*" ${selected === "*" ? "selected" : ""}>All specialties</option>`,
    `<option value="" ${selected === "" ? "selected" : ""}>(no specialty, shared)</option>`,
    ...list.filter(Boolean).map((sp) => `<option value="${esc(sp)}" ${selected === sp ? "selected" : ""}>${esc(sp)}</option>`),
  ].join("");
}

function importCardHtml(ctx) {
  const esc = ctx.escHtml;
  return `
    <details class="card preset-import" ${ui.importOpen ? "open" : ""}>
      <summary><strong>Upload preset lists</strong> <span class="muted small">JSON only. Medicines are not imported here.</span></summary>
      <div class="preset-import-grid">
        <form id="preset-one" class="stack">
          <strong>One file</strong>
          <p class="muted small">A JSON list of names, e.g. <code>[{"name":"Fever","score":40}]</code> or <code>["Fever","Cough"]</code>. Advice sets (<code>{"name":…,"advices":[…]}</code>) are detected. A cleaned pack file (<code>prisma/presets/cardiology.json</code>) carries its own specialty and sections.</p>
          <label class="field"><span class="field-label">File</span><input name="file" type="file" accept=".json,application/json" required /></label>
          <label class="field"><span class="field-label">Specialty</span>
            <input name="specialty" list="preset-specialties" placeholder="e.g. cardiology (leave empty for all doctors)" />
          </label>
          <datalist id="preset-specialties">${(summaryCache?.specialties || []).filter(Boolean).map((sp) => `<option value="${esc(sp)}"></option>`).join("")}</datalist>
          <label class="field"><span class="field-label">Section</span>
            <select name="section">${sectionOptions(esc, "cc", false)}</select>
          </label>
          <label class="field" data-subtype hidden><span class="field-label">List name (sheet lists)</span>
            <input name="subType" placeholder="e.g. gynecology.uterus" />
          </label>
        </form>
        <div class="stack">
          <strong>A whole folder</strong>
          <p class="muted small">Pick the folder that contains <code>preset/</code> (e.g. <code>preset_data/s3_prod</code>). Specialty and section are read from paths like <code>preset/cardiology/chief_complaints/…json</code>. The <code>medicines</code> folder is skipped. A <code>presets/</code> folder of cleaned pack files works too.</p>
          <label class="field"><span class="field-label">Folder</span><input id="preset-folder" type="file" webkitdirectory directory multiple /></label>
          <p id="preset-folder-info" class="muted small"></p>
        </div>
      </div>
      <label class="field field-check preset-overwrite">
        <span class="field-check-control"><input id="preset-overwrite" type="checkbox" /><span class="field-check-caption">Overwrite scores of names that already exist</span></span>
        <small class="muted">Unticked: only new names are added and edited scores are kept. Nothing is ever deleted.</small>
      </label>
      <div class="panel-actions">
        <button type="button" id="preset-preview" class="secondary">Preview (no changes)</button>
        <button type="button" id="preset-import">Import</button>
        <span id="preset-import-msg" class="muted small"></span>
      </div>
      <div id="preset-report"></div>
    </details>`;
}

/**
 * True for a JSON file the server will read as a preset: inside preset/ (raw
 * lists, not medicines), or a cleaned pack in presets/ (index.json skipped).
 */
export function isPresetPath(path) {
  const parts = String(path).split("/").filter(Boolean);
  const file = (parts[parts.length - 1] || "").toLowerCase();
  if (!/\.json$/.test(file)) return false;
  const lower = parts.map((p) => p.toLowerCase());
  if (lower.includes("presets")) return file !== "index.json";
  if (lower.some((p) => p === "medicines" || p === "medicine")) return false;
  return lower.includes("preset") || lower.some((p) => p in SECTION_FOLDERS);
}

async function readJson(file) {
  const text = await file.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${file.webkitRelativePath || file.name} is not valid JSON`);
  }
}

/** Builds the request batches from the chosen inputs. */
async function collectFiles(el) {
  const folder = el.querySelector("#preset-folder").files;
  if (folder && folder.length) {
    const picked = [...folder].filter((f) => isPresetPath(f.webkitRelativePath || f.name));
    if (!picked.length) throw new Error("No preset JSON files found in that folder (looking for preset/<specialty>/<section>/…json or presets/<specialty>.json).");
    const batches = [];
    let cur = [];
    let size = 0;
    for (const f of picked) {
      if (f.size > 3.5 * 1024 * 1024) throw new Error(`${f.webkitRelativePath} is larger than 3.5 MB; split it and upload again.`);
      if (cur.length && size + f.size > BATCH_BYTES) {
        batches.push(cur);
        cur = [];
        size = 0;
      }
      cur.push({ path: f.webkitRelativePath, data: await readJson(f) });
      size += f.size;
    }
    if (cur.length) batches.push(cur);
    return { batches, count: picked.length, skipped: folder.length - picked.length };
  }
  const form = el.querySelector("#preset-one");
  const file = form.file.files[0];
  if (!file) throw new Error("Choose a file or a folder first.");
  if (file.size > 3.5 * 1024 * 1024) throw new Error("File is larger than 3.5 MB; split it and upload again.");
  const section = form.section.value;
  const subType = form.subType.value.trim();
  if (section === "sheet" && !subType) throw new Error("Sheet lists need a list name, e.g. gynecology.uterus");
  const entry = { specialty: form.specialty.value.trim(), section, data: await readJson(file) };
  if (section === "sheet") entry.subType = subType;
  return { batches: [[entry]], count: 1, skipped: 0 };
}

function addCounts(a, b) {
  return { created: a.created + b.created, updated: a.updated + b.updated, unchanged: a.unchanged + b.unchanged };
}

function reportHtml(esc, r, label) {
  const zero = { created: 0, updated: 0, unchanged: 0 };
  const rows = Object.entries(r.terms).sort();
  const total = rows.reduce((t, [, c]) => addCounts(t, c), zero);
  const name = (sec) => summaryCache?.sections.find((x) => x.section === sec)?.label || sec;
  return `
    <p><strong>${esc(label)}</strong> · ${r.files} file(s) · ${r.specialties.length} specialt${r.specialties.length === 1 ? "y" : "ies"}</p>
    <table class="data-table dense">
      <thead><tr><th>Section</th><th class="num">New</th><th class="num">Score changed</th><th class="num">Already there</th></tr></thead>
      <tbody>
        ${rows.map(([sec, c]) => `<tr><td>${esc(name(sec))}</td><td class="num">${c.created}</td><td class="num">${c.updated}</td><td class="num">${c.unchanged}</td></tr>`).join("")}
        ${r.groups.created + r.groups.updated + r.groups.unchanged ? `<tr><td>Advice sets</td><td class="num">${r.groups.created}</td><td class="num">${r.groups.updated}</td><td class="num">${r.groups.unchanged}</td></tr>` : ""}
        <tr><th>Total</th><th class="num">${total.created}</th><th class="num">${total.updated}</th><th class="num">${total.unchanged}</th></tr>
      </tbody>
    </table>
    ${
      r.skipped.length
        ? `<details><summary class="small">${r.skipped.length} file(s) skipped</summary><ul class="plain-list small">${r.skipped
            .slice(0, 100)
            .map((x) => `<li><code>${esc(x.source)}</code> ${esc(x.reason)}</li>`)
            .join("")}</ul></details>`
        : ""
    }`;
}

function bindImport(el, ctx) {
  const esc = ctx.escHtml;
  const details = el.querySelector(".preset-import");
  details.addEventListener("toggle", () => (ui.importOpen = details.open));
  const form = el.querySelector("#preset-one");
  const subWrap = el.querySelector("[data-subtype]");
  form.section.addEventListener("change", () => (subWrap.hidden = form.section.value !== "sheet"));
  const folder = el.querySelector("#preset-folder");
  const info = el.querySelector("#preset-folder-info");
  folder.addEventListener("change", () => {
    const all = [...folder.files];
    const ok = all.filter((f) => isPresetPath(f.webkitRelativePath || f.name));
    const mb = ok.reduce((n, f) => n + f.size, 0) / 1024 / 1024;
    info.textContent = all.length ? `${ok.length} preset file(s), ${mb.toFixed(1)} MB · ${all.length - ok.length} other file(s) ignored. The single-file form is ignored while a folder is chosen.` : "";
  });
  const msg = el.querySelector("#preset-import-msg");
  const out = el.querySelector("#preset-report");
  const buttons = [el.querySelector("#preset-preview"), el.querySelector("#preset-import")];

  const run = async (dryRun) => {
    const overwriteScores = el.querySelector("#preset-overwrite").checked;
    buttons.forEach((b) => (b.disabled = true));
    out.innerHTML = "";
    try {
      msg.textContent = "Reading files…";
      const { batches, count } = await collectFiles(el);
      let merged = null;
      for (let i = 0; i < batches.length; i++) {
        msg.textContent = `${dryRun ? "Checking" : "Importing"} part ${i + 1} of ${batches.length}…`;
        const r = await ctx.api("/admin/presets/import", { method: "POST", body: JSON.stringify({ files: batches[i], overwriteScores, dryRun }) });
        if (!merged) merged = r;
        else {
          for (const [sec, c] of Object.entries(r.terms)) merged.terms[sec] = addCounts(merged.terms[sec] || { created: 0, updated: 0, unchanged: 0 }, c);
          merged.groups = addCounts(merged.groups, r.groups);
          merged.files += r.files;
          merged.specialties = [...new Set([...merged.specialties, ...r.specialties])].sort();
          merged.skipped = merged.skipped.concat(r.skipped);
        }
      }
      msg.textContent = dryRun ? `Preview of ${count} file(s): nothing was saved.` : `Imported ${count} file(s).`;
      out.innerHTML = reportHtml(esc, merged, dryRun ? "Preview: what Import would do" : "Import done");
      if (!dryRun) {
        const keep = out.innerHTML;
        const keepMsg = msg.textContent;
        await renderPresets(ctx);
        const el2 = document.getElementById("view-presets");
        el2.querySelector("#preset-report").innerHTML = keep;
        el2.querySelector("#preset-import-msg").textContent = keepMsg;
      }
    } catch (err) {
      msg.textContent = "";
      out.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  };
  buttons[0].addEventListener("click", () => void run(true));
  buttons[1].addEventListener("click", () => void run(false));
}

// ---------------------------------------------------------------------------
// Terms list
// ---------------------------------------------------------------------------

async function renderTerms(ctx) {
  const box = document.getElementById("preset-list");
  const esc = ctx.escHtml;
  const params = new URLSearchParams({ page: String(ui.page), take: String(ui.take), sort: ui.sort, active: ui.active });
  if (ui.section) params.set("section", ui.section);
  if (ui.specialty !== "*") params.set("specialty", ui.specialty);
  if (ui.q) params.set("q", ui.q);
  let page;
  try {
    page = ctx.asPage(await ctx.api(`/admin/presets/terms?${params}`), ui.take);
  } catch (err) {
    box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }
  ui.page = page.page;
  const secName = (sec) => summaryCache?.sections.find((x) => x.section === sec)?.label || sec;

  box.innerHTML = `
    <form id="preset-filter" class="list-toolbar preset-toolbar">
      <label class="grow"><span>Search</span><input name="q" type="search" value="${esc(ui.q)}" placeholder="Name, Bangla name or code…" /></label>
      <label><span>Section</span><select name="section">${sectionOptions(esc, ui.section, true)}</select></label>
      <label><span>Specialty</span><select name="specialty">${specialtyOptions(esc, ui.specialty)}</select></label>
      <label><span>Show</span><select name="active">
        <option value="all" ${ui.active === "all" ? "selected" : ""}>All</option>
        <option value="active" ${ui.active === "active" ? "selected" : ""}>Shown to doctors</option>
        <option value="inactive" ${ui.active === "inactive" ? "selected" : ""}>Hidden</option>
      </select></label>
      <label><span>Sort</span><select name="sort">
        <option value="score" ${ui.sort === "score" ? "selected" : ""}>Score</option>
        <option value="label" ${ui.sort === "label" ? "selected" : ""}>Name</option>
        <option value="updated" ${ui.sort === "updated" ? "selected" : ""}>Recently changed</option>
      </select></label>
      <div class="panel-actions toolbar-actions"><button type="submit">Apply</button><button type="button" class="secondary" id="preset-reset">Reset</button></div>
    </form>
    <details class="preset-add">
      <summary class="small"><strong>+ Add a term</strong></summary>
      <form id="preset-add" class="form-inline">
        <select name="section" required>${sectionOptions(esc, ui.section || "cc", false)}</select>
        <input name="specialty" list="preset-specialties" placeholder="Specialty (empty = all)" value="${ui.specialty === "*" ? "" : esc(ui.specialty)}" />
        <input name="label" placeholder="Name, e.g. Chest pain" required />
        <input name="labelBn" placeholder="Bangla (optional)" />
        <input name="code" placeholder="Code (optional)" class="compact" />
        <input name="score" type="number" min="0" max="${MAX_SCORE}" value="50" class="compact-num" title="Score" />
        <button type="submit">Add</button>
        <span class="muted small" id="preset-add-msg"></span>
      </form>
    </details>
    <div class="panel-actions preset-bulk">
      <span class="small"><b id="preset-sel">0</b> selected</span>
      <input id="preset-bulk-score" type="number" min="0" max="${MAX_SCORE}" placeholder="Score" class="compact-num" />
      <button type="button" class="secondary" id="preset-bulk-set">Set score</button>
      <button type="button" class="secondary" id="preset-bulk-hide">Hide</button>
      <button type="button" class="secondary" id="preset-bulk-show">Show</button>
    </div>
    ${ctx.pagerHtml({ ...page, idPrefix: "pre-top" })}
    <div class="table-wrap">
      <table class="data-table dense">
        <thead><tr>
          <th><input type="checkbox" id="preset-all" title="Select page" /></th>
          <th>Name</th><th>Section</th><th>Specialty</th><th>Code</th><th class="num">Score</th><th>Doctors</th><th></th>
        </tr></thead>
        <tbody>
          ${
            page.items.length
              ? page.items
                  .map(
                    (t) => `<tr data-id="${esc(t.id)}" class="${t.isActive ? "" : "is-locked-row"}">
                <td><input type="checkbox" class="pick" /></td>
                <td><input class="label preset-label" value="${esc(t.label)}" />${t.labelBn && t.labelBn !== t.label ? `<div class="small muted">${esc(t.labelBn)}</div>` : ""}${t.subType ? `<div class="small muted">${esc(t.subType)}</div>` : ""}</td>
                <td class="small nowrap">${esc(secName(t.section))}</td>
                <td class="small">${esc(t.specialty || "all")}</td>
                <td class="small">${esc(t.code || "")}</td>
                <td class="num"><input class="score compact-num" type="number" min="0" max="${MAX_SCORE}" value="${Number(t.score) || 0}" /></td>
                <td>${t.isActive ? '<span class="badge ok">Shown</span>' : '<span class="badge bad">Hidden</span>'}</td>
                <td class="row-actions dense-actions">
                  <button type="button" class="save secondary">Save</button>
                  <button type="button" class="toggle secondary">${t.isActive ? "Hide" : "Show"}</button>
                </td>
              </tr>`
                  )
                  .join("")
              : `<tr><td colspan="8" class="muted">No terms match. Upload preset lists above, or add one.</td></tr>`
          }
        </tbody>
      </table>
    </div>
    ${ctx.pagerHtml({ ...page, idPrefix: "pre-bottom" })}`;

  const reload = () => renderTerms(ctx);
  box.querySelector("#preset-filter").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    ui.q = String(fd.get("q") || "").trim();
    ui.section = String(fd.get("section") || "");
    ui.specialty = String(fd.get("specialty") ?? "*");
    ui.active = String(fd.get("active") || "all");
    ui.sort = String(fd.get("sort") || "score");
    ui.page = 1;
    void reload();
  });
  box.querySelector("#preset-reset").addEventListener("click", () => {
    Object.assign(ui, { q: "", section: "", specialty: "*", active: "all", sort: "score", page: 1 });
    void renderPresets(ctx);
  });
  box.querySelectorAll("[data-page-go]").forEach((b) =>
    b.addEventListener("click", () => {
      const next = Number(b.dataset.pageGo);
      if (!Number.isFinite(next) || next < 1) return;
      ui.page = next;
      void reload();
    })
  );

  box.querySelector("#preset-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const out = box.querySelector("#preset-add-msg");
    const body = {
      section: String(fd.get("section")),
      specialty: String(fd.get("specialty") || "").trim(),
      label: String(fd.get("label") || "").trim(),
      score: Number(fd.get("score")) || 0,
    };
    const bn = String(fd.get("labelBn") || "").trim();
    const code = String(fd.get("code") || "").trim();
    if (bn) body.labelBn = bn;
    if (code) body.code = code;
    if (body.section === "sheet") {
      const sub = window.prompt("List name for this sheet term (e.g. gynecology.uterus):", "");
      if (!sub) return;
      body.subType = sub.trim();
    }
    try {
      await ctx.api("/admin/presets/terms", { method: "POST", body: JSON.stringify(body) });
      out.textContent = `Added "${body.label}".`;
      e.target.label.value = "";
      e.target.labelBn.value = "";
      e.target.code.value = "";
      ui.sort = "updated";
      ui.page = 1;
      await reload();
      box.querySelector(".preset-add").open = true;
      box.querySelector("#preset-add-msg").textContent = `Added "${body.label}".`;
    } catch (err) {
      out.textContent = err.message;
    }
  });

  const patch = (id, body) => ctx.api(`/admin/presets/terms/${id}`, { method: "PATCH", body: JSON.stringify(body) });
  box.querySelectorAll("tr[data-id]").forEach((tr) => {
    const id = tr.dataset.id;
    const save = tr.querySelector(".save");
    const scoreIn = tr.querySelector(".score");
    const labelIn = tr.querySelector(".label");
    const doSave = async () => {
      const score = Number(scoreIn.value);
      if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) {
        alert(`Score must be a whole number from 0 to ${MAX_SCORE}.`);
        return;
      }
      const body = { score };
      if (labelIn.value.trim() !== labelIn.defaultValue) body.label = labelIn.value.trim();
      save.disabled = true;
      try {
        await patch(id, body);
        scoreIn.defaultValue = String(score);
        labelIn.defaultValue = labelIn.value.trim();
        save.textContent = "Saved";
        setTimeout(() => {
          save.textContent = "Save";
          save.disabled = false;
        }, 700);
      } catch (err) {
        alert(err.message);
        save.disabled = false;
      }
    };
    save.addEventListener("click", () => void doSave());
    [scoreIn, labelIn].forEach((inp) =>
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void doSave();
        }
      })
    );
    tr.querySelector(".toggle").addEventListener("click", async () => {
      const hiding = !tr.classList.contains("is-locked-row");
      try {
        await patch(id, { isActive: !hiding });
        await reload();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  const picks = () => [...box.querySelectorAll("tr[data-id] .pick")].filter((c) => c.checked).map((c) => c.closest("tr").dataset.id);
  const updateSel = () => (box.querySelector("#preset-sel").textContent = String(picks().length));
  box.querySelectorAll(".pick").forEach((c) => c.addEventListener("change", updateSel));
  box.querySelector("#preset-all").addEventListener("change", (e) => {
    box.querySelectorAll(".pick").forEach((c) => (c.checked = e.target.checked));
    updateSel();
  });
  const bulk = async (body) => {
    const ids = picks();
    if (!ids.length) return alert("Tick some rows first.");
    try {
      await ctx.api("/admin/presets/terms/bulk", { method: "PATCH", body: JSON.stringify({ ids, ...body }) });
      await reload();
    } catch (err) {
      alert(err.message);
    }
  };
  box.querySelector("#preset-bulk-set").addEventListener("click", () => {
    const v = Number(box.querySelector("#preset-bulk-score").value);
    if (box.querySelector("#preset-bulk-score").value === "" || !Number.isInteger(v) || v < 0 || v > MAX_SCORE) {
      return alert(`Enter a score from 0 to ${MAX_SCORE}.`);
    }
    void bulk({ score: v });
  });
  box.querySelector("#preset-bulk-hide").addEventListener("click", () => void bulk({ isActive: false }));
  box.querySelector("#preset-bulk-show").addEventListener("click", () => void bulk({ isActive: true }));
}

// ---------------------------------------------------------------------------
// Preset groups (admin-created & imported)
// ---------------------------------------------------------------------------

function parseGroupLines(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf("|");
      if (idx < 0) return { label: line };
      const label = line.slice(0, idx).trim();
      const labelBn = line.slice(idx + 1).trim();
      return labelBn ? { label, labelBn } : { label };
    })
    .filter((x) => x.label);
}

function formatGroupLines(items) {
  return (Array.isArray(items) ? items : [])
    .map((i) => (i?.labelBn ? `${i.label} | ${i.labelBn}` : String(i?.label || "")))
    .filter(Boolean)
    .join("\n");
}

async function renderGroups(ctx) {
  const box = document.getElementById("preset-list");
  const esc = ctx.escHtml;
  const params = new URLSearchParams();
  if (ui.groupSection) params.set("section", ui.groupSection);
  if (ui.groupSpecialty !== "*") params.set("specialty", ui.groupSpecialty);
  let rows;
  try {
    rows = await ctx.api(`/admin/presets/groups${params.toString() ? `?${params}` : ""}`);
  } catch (err) {
    box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }
  const secName = (sec) => summaryCache?.sections.find((x) => x.section === sec)?.label || sec;

  box.innerHTML = `
    <p class="muted small">Preset groups let doctors insert several lines at once in any prescription section (advice sets, common diagnosis/investigation bundles, etc.).</p>
    <form id="group-filter" class="list-toolbar preset-toolbar">
      <label><span>Section</span><select name="section">${sectionOptions(esc, ui.groupSection, true)}</select></label>
      <label><span>Specialty</span><select name="specialty">${specialtyOptions(esc, ui.groupSpecialty)}</select></label>
      <div class="panel-actions toolbar-actions"><button type="submit">Apply</button><button type="button" class="secondary" id="group-reset">Reset</button></div>
    </form>
    <details class="preset-add">
      <summary class="small"><strong>+ Create preset group</strong></summary>
      <form id="group-add" class="stack" style="margin-top:8px;">
        <div class="form-inline">
          <select name="section" required>${sectionOptions(esc, ui.groupSection || "adv", false)}</select>
          <input name="specialty" list="preset-specialties" placeholder="Specialty (empty = all)" value="${ui.groupSpecialty === "*" ? "" : esc(ui.groupSpecialty)}" />
          <input name="name" placeholder="Group name, e.g. Diabetes lifestyle advice" required />
          <input name="score" type="number" min="0" max="${MAX_SCORE}" value="50" class="compact-num" title="Score" />
        </div>
        <label class="field">
          <span class="field-label">Items (one per line; optional <code>| Bangla</code>)</span>
          <textarea name="items" rows="4" placeholder="Avoid sugar and sweets | চিনি ও মিষ্টি খাবার পরিহার করুন&#10;Walk 30 minutes daily | প্রতিদিন ৩০ মিনিট হাঁটুন" required></textarea>
        </label>
        <div class="panel-actions">
          <button type="submit">Create group</button>
          <span class="muted small" id="group-add-msg"></span>
        </div>
      </form>
    </details>
    <div class="table-wrap">
      <table class="data-table dense">
        <thead><tr><th>Name</th><th>Section</th><th>Specialty</th><th>Items</th><th class="num">Score</th><th>Doctors</th><th></th></tr></thead>
        <tbody>
          ${
            rows.length
              ? rows
                  .map(
                    (g) => `<tr data-id="${esc(g.id)}" class="${g.isActive ? "" : "is-locked-row"}">
                <td><input class="name preset-label" value="${esc(g.name)}" /></td>
                <td class="small nowrap">${esc(secName(g.section))}</td>
                <td class="small">${esc(g.specialty || "all")}</td>
                <td class="small">
                  <details>
                    <summary>${(Array.isArray(g.items) ? g.items : []).length} item(s) — edit</summary>
                    <textarea class="items-edit" rows="4" style="width:100%;min-width:240px;margin-top:4px;">${esc(formatGroupLines(g.items))}</textarea>
                  </details>
                </td>
                <td class="num"><input class="score compact-num" type="number" min="0" max="${MAX_SCORE}" value="${Number(g.score) || 0}" /></td>
                <td>${g.isActive ? '<span class="badge ok">Shown</span>' : '<span class="badge bad">Hidden</span>'}</td>
                <td class="row-actions dense-actions">
                  <button type="button" class="save secondary">Save</button>
                  <button type="button" class="toggle secondary">${g.isActive ? "Hide" : "Show"}</button>
                </td>
              </tr>`
                  )
                  .join("")
              : `<tr><td colspan="7" class="muted">No preset groups match. Create one above or upload advice_groups.json.</td></tr>`
          }
        </tbody>
      </table>
    </div>`;

  box.querySelector("#group-filter").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    ui.groupSection = String(fd.get("section") || "");
    ui.groupSpecialty = String(fd.get("specialty") ?? "*");
    void renderGroups(ctx);
  });
  box.querySelector("#group-reset").addEventListener("click", () => {
    ui.groupSection = "";
    ui.groupSpecialty = "*";
    void renderGroups(ctx);
  });

  box.querySelector("#group-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = box.querySelector("#group-add-msg");
    const items = parseGroupLines(fd.get("items"));
    if (!items.length) {
      msg.textContent = "Add at least one item line.";
      return;
    }
    const body = {
      section: String(fd.get("section")),
      specialty: String(fd.get("specialty") || "").trim(),
      name: String(fd.get("name") || "").trim(),
      score: Number(fd.get("score")) || 50,
      items,
    };
    try {
      await ctx.api("/admin/presets/groups", { method: "POST", body: JSON.stringify(body) });
      await renderGroups(ctx);
      const det = box.querySelector(".preset-add");
      if (det) det.open = true;
      const m2 = box.querySelector("#group-add-msg");
      if (m2) m2.textContent = `Created "${body.name}" (${items.length} items).`;
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  box.querySelectorAll("tr[data-id]").forEach((tr) => {
    const id = tr.dataset.id;
    const patch = (body) => ctx.api(`/admin/presets/groups/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    tr.querySelector(".save").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const score = Number(tr.querySelector(".score").value);
      if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) return alert(`Score must be 0 to ${MAX_SCORE}.`);
      const items = parseGroupLines(tr.querySelector(".items-edit").value);
      if (!items.length) return alert("Group must have at least one item.");
      btn.disabled = true;
      try {
        await patch({ score, name: tr.querySelector(".name").value.trim(), items });
        btn.textContent = "Saved";
        setTimeout(() => {
          btn.textContent = "Save";
          btn.disabled = false;
        }, 700);
      } catch (err) {
        alert(err.message);
        btn.disabled = false;
      }
    });
    tr.querySelector(".toggle").addEventListener("click", async () => {
      try {
        await patch({ isActive: tr.classList.contains("is-locked-row") });
        await renderGroups(ctx);
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Dose rules (standard dose per generic)
// ---------------------------------------------------------------------------

/** Child, kidney and pregnancy fields: in the add form, and under a rule in the table. */
const DOSE_GUIDE_FIELDS = [
  { title: "Child (under 12)", fields: [
    { key: "childMgPerKg", label: "mg/kg, one dose", num: true, max: 100 },
    { key: "childTimes", label: "Times a day", num: true, max: 4 },
    { key: "childMaxMg", label: "Most mg, one dose", num: true, max: 100000 },
    { key: "childNote", label: "Note" },
  ] },
  { title: "Kidney", fields: [
    { key: "renalEgfrBelow", label: "Show if eGFR under", num: true, max: 150 },
    { key: "renalNote", label: "Advice" },
  ] },
  { title: "Pregnancy", fields: [{ key: "pregnancyNote", label: "Advice" }] },
];

function doseGuideFieldsHtml(esc, r = {}) {
  return `<div class="dose-guide">${DOSE_GUIDE_FIELDS.map(
    (g) => `<fieldset><legend>${g.title}</legend>${g.fields
      .map((f) => `<label class="${f.num ? "" : "grow"}"><span>${f.label}</span><input data-guide="${f.key}" ${f.num ? `type="number" step="${f.key === "childTimes" ? 1 : "any"}" min="0" max="${f.max}"` : 'maxlength="500"'} value="${esc(r[f.key] ?? "")}" /></label>`)
      .join("")}</fieldset>`
  ).join("")}</div>`;
}

/** Which advice a rule has, so a missing one is seen without opening the row. */
function doseGuideBadges(r) {
  const has = [(r.childMgPerKg || r.childNote) && "Child", r.renalNote && "Kidney", r.pregnancyNote && "Pregnancy"].filter(Boolean);
  return has.length ? `<div class="muted small">${has.join(" · ")}</div>` : "";
}

/** The fields as the API takes them: an empty number is null, which clears it. */
function readDoseGuide(root) {
  const out = {};
  for (const input of root.querySelectorAll("[data-guide]")) {
    if (input.validity.badInput) throw new Error("Child and kidney limits must be numbers.");
    const v = input.value.trim();
    out[input.dataset.guide] = input.type === "number" ? (v ? Number(v) : null) : v;
  }
  return out;
}

async function renderDoseRules(ctx) {
  const box = document.getElementById("preset-list");
  const esc = ctx.escHtml;
  const params = new URLSearchParams({
    page: String(ui.dosePage),
    take: String(ui.doseTake),
    active: ui.doseActive,
  });
  if (ui.doseQ) params.set("q", ui.doseQ);

  let page;
  try {
    page = ctx.asPage(await ctx.api(`/admin/presets/dose-rules?${params}`), ui.doseTake);
  } catch (err) {
    box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }
  ui.dosePage = page.page;

  box.innerHTML = `
    <p class="muted small">What doctors see in the <strong>Dose guide</strong> of a medicine: the standard dose, and advice for children, kidney disease and pregnancy. Nothing is filled in for the doctor: they press Use, then confirm the dose. Enter only what your clinical reviewer has checked.</p>
    <p class="muted small">Write the generic exactly as in the medicine list, salt included. A rule without a form gives doses for tablets, capsules, syrups and suspensions only; for an injection, drop or cream write the form.</p>
    <form id="dose-filter" class="list-toolbar preset-toolbar">
      <label class="grow"><span>Search</span><input name="q" type="search" value="${esc(ui.doseQ)}" placeholder="Generic, form, strength, dose…" /></label>
      <label><span>Show</span><select name="active">
        <option value="all" ${ui.doseActive === "all" ? "selected" : ""}>All</option>
        <option value="active" ${ui.doseActive === "active" ? "selected" : ""}>Shown</option>
        <option value="inactive" ${ui.doseActive === "inactive" ? "selected" : ""}>Hidden</option>
      </select></label>
      <div class="panel-actions toolbar-actions"><button type="submit">Apply</button><button type="button" class="secondary" id="dose-reset">Reset</button></div>
    </form>
    <details class="preset-add">
      <summary class="small"><strong>+ Add dose rule</strong></summary>
      <form id="dose-add" class="form-inline" style="margin-top:8px;">
        <input name="generic" placeholder="Generic, e.g. Paracetamol" required />
        <input name="form" placeholder="Form (Tablet, Syrup)" class="compact" />
        <input name="strength" placeholder="Strength (500mg)" class="compact" />
        <input name="dose" placeholder="Dose (1+0+1)" class="compact" />
        <input name="duration" placeholder="Duration (5 days)" class="compact" />
        <input name="meal" placeholder="Meal (After meal)" class="compact" />
        <input name="route" placeholder="Route (Oral)" class="compact" />
        <input name="note" placeholder="Note (optional)" />
        ${doseGuideFieldsHtml(esc)}
        <button type="submit">Add</button>
        <span class="muted small" id="dose-add-msg"></span>
      </form>
    </details>
    <details class="preset-add">
      <summary class="small"><strong>Import dose rules JSON (bulk)</strong></summary>
      <form id="dose-import" class="stack" style="margin-top:8px;">
        <p class="muted small">Upload a JSON array of <code>[{"generic":"Paracetamol","form":"Tablet","strength":"500mg","dose":"1+1+1","duration":"5 days","meal":"After meal"}]</code>.
        Optional for special patients: <code>childMgPerKg</code> (one dose), <code>childTimes</code> (1 to 4 a day), <code>childMaxMg</code> (one dose), <code>childNote</code>, <code>renalEgfrBelow</code>, <code>renalNote</code>, <code>pregnancyNote</code>.
        Overwriting keeps these when the file does not have them.</p>
        <ul class="small error" id="dose-import-skipped"></ul>
        <div class="form-inline">
          <input name="file" type="file" accept=".json,application/json" required />
          <label class="small"><input name="overwrite" type="checkbox" /> Overwrite existing</label>
          <button type="submit">Import</button>
          <span class="muted small" id="dose-import-msg"></span>
        </div>
      </form>
    </details>
    ${ctx.pagerHtml({ ...page, idPrefix: "dose-top" })}
    <div class="table-wrap">
      <table class="data-table dense">
        <thead><tr><th>Generic</th><th>Form / Strength</th><th>Dose</th><th>Duration</th><th>Meal</th><th>Note</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${
            page.items.length
              ? page.items
                  .map(
                    (r) => `<tr data-id="${esc(r.id)}" class="${r.isActive ? "" : "is-locked-row"}">
                <td><strong>${esc(r.generic)}</strong>${doseGuideBadges(r)}</td>
                <td class="small">${esc([r.form, r.strength].filter(Boolean).join(" · ") || "—")}</td>
                <td><input class="dose compact" value="${esc(r.dose)}" /></td>
                <td><input class="duration compact" value="${esc(r.duration)}" /></td>
                <td><input class="meal compact" value="${esc(r.meal)}" /></td>
                <td><input class="note" value="${esc(r.note)}" /></td>
                <td>${r.isActive ? '<span class="badge ok">Shown</span>' : '<span class="badge bad">Hidden</span>'}</td>
                <td class="row-actions dense-actions">
                  <button type="button" class="save secondary">Save</button>
                  <button type="button" class="guide secondary" aria-expanded="false">Child, kidney, pregnancy</button>
                  <button type="button" class="toggle secondary">${r.isActive ? "Hide" : "Show"}</button>
                  <button type="button" class="del secondary">Delete</button>
                </td>
              </tr>
              <tr class="dose-guide-row" hidden><td colspan="8">${doseGuideFieldsHtml(esc, r)}<span class="muted small">Press Save above to keep changes.</span></td></tr>`
                  )
                  .join("")
              : `<tr><td colspan="8" class="muted">No dose rules yet. Add one above or import a JSON file.</td></tr>`
          }
        </tbody>
      </table>
    </div>
    ${ctx.pagerHtml({ ...page, idPrefix: "dose-bottom" })}`;

  const reload = () => renderDoseRules(ctx);
  box.querySelector("#dose-filter").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    ui.doseQ = String(fd.get("q") || "").trim();
    ui.doseActive = String(fd.get("active") || "all");
    ui.dosePage = 1;
    void reload();
  });
  box.querySelector("#dose-reset").addEventListener("click", () => {
    ui.doseQ = "";
    ui.doseActive = "all";
    ui.dosePage = 1;
    void reload();
  });
  box.querySelectorAll("[data-page-go]").forEach((b) =>
    b.addEventListener("click", () => {
      const next = Number(b.dataset.pageGo);
      if (!Number.isFinite(next) || next < 1) return;
      ui.dosePage = next;
      void reload();
    })
  );

  box.querySelector("#dose-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = box.querySelector("#dose-add-msg");
    const body = () => ({
      generic: String(fd.get("generic") || "").trim(),
      form: String(fd.get("form") || "").trim(),
      strength: String(fd.get("strength") || "").trim(),
      dose: String(fd.get("dose") || "").trim(),
      duration: String(fd.get("duration") || "").trim(),
      meal: String(fd.get("meal") || "").trim(),
      route: String(fd.get("route") || "").trim(),
      note: String(fd.get("note") || "").trim(),
      ...readDoseGuide(e.target),
    });
    try {
      await ctx.api("/admin/presets/dose-rules", { method: "POST", body: JSON.stringify(body()) });
      await reload();
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  box.querySelector("#dose-import").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = box.querySelector("#dose-import-msg");
    const file = e.target.file.files[0];
    if (!file) return;
    try {
      const parsed = await readJson(file);
      const rules = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rules) ? parsed.rules : null;
      if (!rules) throw new Error("JSON must be an array of dose rule objects.");
      const res = await ctx.api("/admin/presets/dose-rules/import", {
        method: "POST",
        body: JSON.stringify({ rules, overwrite: !!fd.get("overwrite") }),
      });
      await reload();
      const m2 = box.querySelector("#dose-import-msg");
      if (m2) m2.textContent = `Imported: ${res.created} new, ${res.updated} updated, ${res.unchanged} unchanged${res.skipped.length ? `, ${res.skipped.length} not saved` : ""}.`;
      const list = box.querySelector("#dose-import-skipped");
      if (list && res.skipped.length) {
        list.innerHTML = res.skipped.map((x) => `<li>Row ${x.row}${x.generic ? ` (${esc(x.generic)})` : ""}: ${esc(x.reason)}</li>`).join("");
        list.closest("details").open = true;
      }
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  box.querySelectorAll("tr[data-id]").forEach((tr) => {
    const id = tr.dataset.id;
    const guideRow = tr.nextElementSibling;
    tr.querySelector(".guide").addEventListener("click", (e) => {
      guideRow.hidden = !guideRow.hidden;
      e.currentTarget.setAttribute("aria-expanded", String(!guideRow.hidden));
    });
    tr.querySelector(".save").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await ctx.api(`/admin/presets/dose-rules/${id}`, {
          method: "PATCH",
          body: JSON.stringify({
            dose: tr.querySelector(".dose").value.trim(),
            duration: tr.querySelector(".duration").value.trim(),
            meal: tr.querySelector(".meal").value.trim(),
            note: tr.querySelector(".note").value.trim(),
            ...readDoseGuide(guideRow),
          }),
        });
        btn.textContent = "Saved";
        setTimeout(() => {
          btn.textContent = "Save";
          btn.disabled = false;
        }, 700);
      } catch (err) {
        alert(err.message);
        btn.disabled = false;
      }
    });
    tr.querySelector(".toggle").addEventListener("click", async () => {
      try {
        await ctx.api(`/admin/presets/dose-rules/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ isActive: tr.classList.contains("is-locked-row") }),
        });
        await reload();
      } catch (err) {
        alert(err.message);
      }
    });
    tr.querySelector(".del").addEventListener("click", async () => {
      if (!window.confirm("Delete this dose rule?")) return;
      try {
        await ctx.api(`/admin/presets/dose-rules/${id}`, { method: "DELETE" });
        await reload();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Clinical settings (follow-up days, vitals list, ranking weights)
// ---------------------------------------------------------------------------

async function renderSettings(ctx) {
  const box = document.getElementById("preset-list");
  const esc = ctx.escHtml;
  let s;
  try {
    s = await ctx.api("/admin/presets/settings");
  } catch (err) {
    box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }

  const vitalRowHtml = (v) => `
    <tr class="vital-row">
      <td><input class="v-enabled" type="checkbox" ${v.enabled ? "checked" : ""} /></td>
      <td><input class="v-key compact" value="${esc(v.key)}" placeholder="bp" required /></td>
      <td><input class="v-label compact" value="${esc(v.label)}" placeholder="BP" required /></td>
      <td><input class="v-unit compact" value="${esc(v.unit || "")}" placeholder="mmHg" /></td>
      <td><input class="v-ph compact" value="${esc(v.placeholder || "")}" placeholder="120/80" /></td>
      <td><button type="button" class="v-del secondary">Remove</button></td>
    </tr>`;

  box.innerHTML = `
    <form id="clinical-settings-form" class="stack">
      <div class="card">
        <strong>Follow-up day presets</strong>
        <p class="muted small">Quick-pick follow-up day chips shown in the prescription editor (comma-separated, 1–365).</p>
        <input name="followUpDays" value="${esc((s.followUpDays || []).join(", "))}" placeholder="3, 5, 7, 10, 14, 21, 30, 60, 90" required />
      </div>

      <div class="card">
        <div class="panel-actions" style="justify-content:space-between;">
          <div>
            <strong>Vitals list</strong>
            <p class="muted small">Fields shown in the On Examination / Vitals bar.</p>
          </div>
          <button type="button" id="vital-add" class="secondary">+ Add vital</button>
        </div>
        <div class="table-wrap">
          <table class="data-table dense">
            <thead><tr><th>On</th><th>Key</th><th>Label</th><th>Unit</th><th>Placeholder</th><th></th></tr></thead>
            <tbody id="vitals-tbody">
              ${(s.vitals || []).map(vitalRowHtml).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <strong>Suggestion ranking weights (0–100)</strong>
        <p class="muted small">Controls how autocomplete ranks doctor history vs platform preset scores vs pharma boost.</p>
        <div class="form-inline">
          <label class="field"><span class="field-label">Doctor personal usage</span><input name="rw_doctorPersonal" type="number" min="0" max="100" value="${Number(s.rankingWeights?.doctorPersonal ?? 50)}" class="compact-num" /></label>
          <label class="field"><span class="field-label">Platform preset score</span><input name="rw_platformScore" type="number" min="0" max="100" value="${Number(s.rankingWeights?.platformScore ?? 30)}" class="compact-num" /></label>
          <label class="field"><span class="field-label">Pharma / catalog boost</span><input name="rw_pharmaBoost" type="number" min="0" max="100" value="${Number(s.rankingWeights?.pharmaBoost ?? 20)}" class="compact-num" /></label>
          <label class="field"><span class="field-label">Prefix match bonus</span><input name="rw_prefixMatch" type="number" min="0" max="100" value="${Number(s.rankingWeights?.prefixMatch ?? 15)}" class="compact-num" /></label>
        </div>
      </div>

      <div class="panel-actions">
        <button type="submit">Save settings</button>
        <span id="settings-msg" class="muted small">${s.updatedAt ? `Last saved: ${esc(new Date(s.updatedAt).toLocaleString())}` : ""}</span>
      </div>
    </form>`;

  const tbody = box.querySelector("#vitals-tbody");
  const bindVitalDel = (tr) => {
    tr.querySelector(".v-del").addEventListener("click", () => tr.remove());
  };
  tbody.querySelectorAll("tr.vital-row").forEach(bindVitalDel);
  box.querySelector("#vital-add").addEventListener("click", () => {
    tbody.insertAdjacentHTML("beforeend", vitalRowHtml({ key: "", label: "", unit: "", placeholder: "", enabled: true }));
    bindVitalDel(tbody.lastElementChild);
  });

  box.querySelector("#clinical-settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = box.querySelector("#settings-msg");
    const fd = new FormData(e.target);
    const followUpDays = String(fd.get("followUpDays") || "")
      .split(/[,\s]+/)
      .map((x) => Number(x.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 365);
    const vitals = [...tbody.querySelectorAll("tr.vital-row")]
      .map((tr) => ({
        enabled: tr.querySelector(".v-enabled").checked,
        key: tr.querySelector(".v-key").value.trim(),
        label: tr.querySelector(".v-label").value.trim(),
        unit: tr.querySelector(".v-unit").value.trim(),
        placeholder: tr.querySelector(".v-ph").value.trim(),
      }))
      .filter((v) => v.key && v.label);
    const rankingWeights = {
      doctorPersonal: Number(fd.get("rw_doctorPersonal")) || 0,
      platformScore: Number(fd.get("rw_platformScore")) || 0,
      pharmaBoost: Number(fd.get("rw_pharmaBoost")) || 0,
      prefixMatch: Number(fd.get("rw_prefixMatch")) || 0,
    };
    msg.textContent = "Saving…";
    try {
      const saved = await ctx.api("/admin/presets/settings", {
        method: "PUT",
        body: JSON.stringify({ followUpDays, vitals, rankingWeights }),
      });
      msg.textContent = `Saved (${new Date(saved.updatedAt).toLocaleTimeString()}).`;
    } catch (err) {
      msg.textContent = err.message;
    }
  });
}
