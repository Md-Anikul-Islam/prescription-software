/**
 * Per-doctor pin / boost (M-05).
 *
 * Pick a doctor, then a section: the doctor's own terms (or medicines) are
 * listed in the order that doctor sees them. Pin keeps an item first; Boost
 * and Lower move it by a step; Reset goes back to the doctor's own use.
 * Items the doctor has not used yet can be added from the catalogue (pinned
 * or boosted). The doctor's browser picks changes up on its next sync
 * (within 5 minutes, on sign-in, or when back online).
 */

const st = {
  doctor: null,
  section: "cc",
  q: "",
  sections: null,
  step: 5,
};

/**
 * @param {{ api: Function, escHtml: Function, asPage: Function }} ctx
 * @param {HTMLElement} box
 */
export async function renderDoctorScores(ctx, box) {
  const esc = ctx.escHtml;
  if (!st.sections) {
    try {
      st.sections = await ctx.api("/admin/doctor-scores/sections");
    } catch (err) {
      box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
      return;
    }
  }
  box.innerHTML = `
    <p class="muted small">Pin or boost an item for one doctor only. It moves in that doctor's suggestions (quick picks and search) after their next sync — within 5 minutes, on sign-in, or when they come back online. Platform scores for everyone stay on the Terms tab.</p>
    <div class="ds-picker">
      <label class="field grow"><span class="field-label">Doctor</span>
        <input id="ds-doc-q" type="search" placeholder="Search doctors by name, email or phone…" autocomplete="off" value="${st.doctor ? esc(st.doctor.fullName) : ""}" />
      </label>
      <ul id="ds-doc-list" class="ds-doc-list" hidden></ul>
    </div>
    <div id="ds-body"></div>`;

  bindDoctorPicker(ctx, box);
  if (st.doctor) await renderBody(ctx, box.querySelector("#ds-body"));
  else box.querySelector("#ds-body").innerHTML = `<p class="muted">Choose a doctor to see their suggestion order.</p>`;
}

function bindDoctorPicker(ctx, box) {
  const esc = ctx.escHtml;
  const input = box.querySelector("#ds-doc-q");
  const list = box.querySelector("#ds-doc-list");
  let timer = 0;
  let req = 0;
  const search = async () => {
    const q = input.value.trim();
    const id = ++req;
    try {
      const raw = await ctx.api(`/users?role=DOCTOR&status=all&q=${encodeURIComponent(q)}&take=15&page=1`);
      if (id !== req) return;
      const docs = ctx.asPage(raw).items;
      list.innerHTML = docs.length
        ? docs
            .map(
              (d) => `<li><button type="button" class="ds-doc" data-id="${esc(d.id)}" data-name="${esc(d.fullName || d.email || d.id)}">
                <strong>${esc(d.fullName || "—")}</strong>
                <span class="muted small">${esc([d.specialty, d.email || d.phone].filter(Boolean).join(" · "))}</span>
              </button></li>`
            )
            .join("")
        : `<li class="muted small">No doctors match.</li>`;
      list.hidden = false;
      list.querySelectorAll(".ds-doc").forEach((b) =>
        b.addEventListener("click", () => {
          st.doctor = { id: b.dataset.id, fullName: b.dataset.name };
          st.q = "";
          void renderDoctorScores(ctx, box);
        })
      );
    } catch (err) {
      if (id !== req) return;
      list.innerHTML = `<li class="error small">${esc(err.message)}</li>`;
      list.hidden = false;
    }
  };
  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void search(), 220);
  });
  input.addEventListener("focus", () => {
    if (!st.doctor || input.value !== st.doctor.fullName) void search();
    else input.select();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") list.hidden = true;
  });
  input.addEventListener("blur", () => window.setTimeout(() => (list.hidden = true), 200));
}

async function renderBody(ctx, body) {
  const esc = ctx.escHtml;
  let ov;
  let page;
  try {
    [ov, page] = await Promise.all([
      ctx.api(`/admin/doctor-scores/${encodeURIComponent(st.doctor.id)}`),
      ctx.api(`/admin/doctor-scores/${encodeURIComponent(st.doctor.id)}/items?section=${encodeURIComponent(st.section)}&take=100${st.q ? `&q=${encodeURIComponent(st.q)}` : ""}`),
    ]);
  } catch (err) {
    body.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }
  st.step = ov.step || 5;
  const sec = ov.sections.find((s) => s.key === st.section) || ov.sections[0];
  const meta = st.sections.find((s) => s.key === sec.key);
  const isMed = sec.kind === "med";
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString() : "—");
  const adj = (n) => (n > 0 ? `+${n}` : String(n));

  body.innerHTML = `
    <div class="ds-head">
      <div>
        <strong>${esc(ov.doctor.fullName)}</strong>
        <span class="muted small">${esc(ov.doctor.specialty || "")}</span>
      </div>
      <button type="button" class="secondary" id="ds-reset-all" title="Clear every pin and boost for this doctor">Reset all for this doctor</button>
    </div>
    <div class="preset-sections ds-sections">
      ${ov.sections
        .map(
          (s) => `<button type="button" class="preset-sec ${s.key === sec.key ? "on" : ""}" data-ds-sec="${esc(s.key)}">
            <span>${esc(s.label)}</span>
            <b>${s.items}</b>
            <small class="muted">${s.pinned ? `${s.pinned} pinned` : ""}${s.pinned && s.adjusted ? " · " : ""}${s.adjusted ? `${s.adjusted} adjusted` : ""}${!s.pinned && !s.adjusted ? "&nbsp;" : ""}</small>
          </button>`
        )
        .join("")}
    </div>

    <details class="preset-add" id="ds-add-wrap">
      <summary class="small"><strong>+ Pin or boost an item this doctor has not used yet</strong></summary>
      <form id="ds-add" class="form-inline" style="margin-top:8px;">
        <input name="q" type="search" placeholder="${isMed ? "Search medicine brand or generic…" : "Search the catalogue, or type a new term…"}" autocomplete="off" required />
        <button type="submit" class="secondary">Search</button>
        <span class="muted small" id="ds-add-msg"></span>
      </form>
      <div id="ds-add-results"></div>
    </details>

    <form id="ds-filter" class="list-toolbar preset-toolbar">
      <label class="grow"><span>Find in ${esc(sec.label)}</span><input name="q" type="search" value="${esc(st.q)}" placeholder="Filter this doctor's items…" /></label>
      <div class="panel-actions toolbar-actions">
        <button type="submit">Apply</button>
        <button type="button" class="secondary" id="ds-reset-sec">Reset this section</button>
      </div>
    </form>

    <p class="muted small">${page.total} item(s), in the order ${esc(ov.doctor.fullName)} sees them. Score = own use (halved every 60 days unused) + admin adjust. Boost / Lower move by ${st.step}.</p>
    <div class="table-wrap">
      <table class="data-table dense ds-table">
        <thead><tr>
          <th class="num">#</th><th>${isMed ? "Medicine" : "Term"}</th><th class="num">Uses</th><th>Last used</th>
          <th class="num">Own score</th><th class="num">Admin</th><th class="num">Score</th><th>Status</th><th></th>
        </tr></thead>
        <tbody>
          ${
            page.items.length
              ? page.items
                  .map(
                    (it) => `<tr data-key="${esc(it.key)}" class="${it.hidden ? "is-locked-row" : ""}">
                <td class="num">${it.position}</td>
                <td>${esc(it.label)}${it.labelBn ? `<div class="small muted">${esc(it.labelBn)}</div>` : ""}${it.generic ? `<div class="small muted">${esc(it.generic)}</div>` : ""}</td>
                <td class="num">${it.useCount}</td>
                <td class="small nowrap">${fmtDate(it.lastUsedAt)}</td>
                <td class="num">${it.decayed}</td>
                <td class="num">${it.adminAdjust ? `<b>${adj(it.adminAdjust)}</b>` : "0"}</td>
                <td class="num">${it.score}</td>
                <td>${it.pinned ? '<span class="badge ok">Pinned</span>' : it.hidden ? '<span class="badge bad">Hidden</span>' : it.adminAdjust > 0 ? '<span class="badge">Boosted</span>' : it.adminAdjust < 0 ? '<span class="badge">Lowered</span>' : ""}${!it.useCount ? ' <span class="badge">Admin-added</span>' : ""}</td>
                <td class="row-actions dense-actions">
                  <button type="button" class="secondary" data-act="${it.pinned ? "unpin" : "pin"}">${it.pinned ? "Unpin" : "Pin"}</button>
                  <button type="button" class="secondary" data-act="boost" title="+${st.step}">Boost</button>
                  <button type="button" class="secondary" data-act="lower" title="−${st.step}">Lower</button>
                  <button type="button" class="secondary" data-act="reset" ${!it.pinned && !it.adminAdjust ? "disabled" : ""}>Reset</button>
                </td>
              </tr>`
                  )
                  .join("")
              : `<tr><td colspan="9" class="muted">${st.q ? "No items match." : "This doctor has no items in this section yet. Use “Pin or boost an item” above to add one."}</td></tr>`
          }
        </tbody>
      </table>
    </div>`;

  const reload = () => renderBody(ctx, body);
  const base = `/admin/doctor-scores/${encodeURIComponent(st.doctor.id)}`;
  const adjust = (payload) => ctx.api(`${base}/adjust`, { method: "POST", body: JSON.stringify({ section: sec.key, ...payload }) });

  body.querySelectorAll("[data-ds-sec]").forEach((b) =>
    b.addEventListener("click", () => {
      st.section = b.dataset.dsSec;
      st.q = "";
      void reload();
    })
  );
  body.querySelector("#ds-filter").addEventListener("submit", (e) => {
    e.preventDefault();
    st.q = String(new FormData(e.target).get("q") || "").trim();
    void reload();
  });
  body.querySelector("#ds-reset-sec").addEventListener("click", async () => {
    if (!window.confirm(`Clear every pin and boost in ${sec.label} for ${ov.doctor.fullName}?`)) return;
    try {
      await ctx.api(`${base}/reset?section=${encodeURIComponent(sec.key)}`, { method: "POST" });
      await reload();
    } catch (err) {
      alert(err.message);
    }
  });
  body.querySelector("#ds-reset-all").addEventListener("click", async () => {
    if (!window.confirm(`Clear every pin and boost in all sections for ${ov.doctor.fullName}?`)) return;
    try {
      await ctx.api(`${base}/reset`, { method: "POST" });
      await reload();
    } catch (err) {
      alert(err.message);
    }
  });

  body.querySelectorAll("tr[data-key] [data-act]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const key = btn.closest("tr").dataset.key;
      btn.disabled = true;
      try {
        await adjust({ key, action: btn.dataset.act });
        await reload();
      } catch (err) {
        alert(err.message);
        btn.disabled = false;
      }
    })
  );

  bindAdd(ctx, body, sec, meta, adjust, reload);
}

function bindAdd(ctx, body, sec, meta, adjust, reload) {
  const esc = ctx.escHtml;
  const form = body.querySelector("#ds-add");
  const out = body.querySelector("#ds-add-results");
  const msg = body.querySelector("#ds-add-msg");
  const isMed = sec.kind === "med";

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = String(new FormData(form).get("q") || "").trim();
    if (!q) return;
    msg.textContent = "Searching…";
    out.innerHTML = "";
    /** @type {{ item: object, label: string, sub: string }[]} */
    let rows = [];
    try {
      if (isMed) {
        const page = ctx.asPage(await ctx.api(`/medicines?q=${encodeURIComponent(q)}&take=15&active=true`));
        rows = page.items.map((m) => ({
          item: { id: m.id },
          label: [m.brand, m.strength, m.form].filter(Boolean).join(" "),
          sub: [m.generic, m.company].filter(Boolean).join(" · "),
        }));
      } else {
        if (meta?.catalogSection) {
          const page = ctx.asPage(await ctx.api(`/admin/presets/terms?section=${encodeURIComponent(meta.catalogSection)}&q=${encodeURIComponent(q)}&take=15&active=active`));
          const seen = new Set();
          rows = page.items
            .filter((t) => {
              const k = t.label.trim().toLowerCase();
              if (seen.has(k)) return false;
              seen.add(k);
              return true;
            })
            .map((t) => ({ item: { label: t.label, ...(t.labelBn ? { labelBn: t.labelBn } : {}) }, label: t.label, sub: [t.labelBn, t.specialty || "all"].filter(Boolean).join(" · ") }));
        }
        if (!rows.some((r) => r.label.trim().toLowerCase() === q.toLowerCase())) {
          rows.push({ item: { label: q }, label: q, sub: "New term (as typed)" });
        }
      }
    } catch (err) {
      msg.textContent = err.message;
      return;
    }
    msg.textContent = rows.length ? "" : "Nothing found.";
    out.innerHTML = rows.length
      ? `<table class="data-table dense"><tbody>
          ${rows
            .map(
              (r, i) => `<tr data-i="${i}">
                <td>${esc(r.label)}<div class="small muted">${esc(r.sub)}</div></td>
                <td class="row-actions dense-actions">
                  <button type="button" class="secondary" data-add="pin">Pin</button>
                  <button type="button" class="secondary" data-add="boost">Boost</button>
                </td>
              </tr>`
            )
            .join("")}
        </tbody></table>`
      : "";
    out.querySelectorAll("[data-add]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const r = rows[Number(btn.closest("tr").dataset.i)];
        btn.disabled = true;
        try {
          await adjust({ item: r.item, action: btn.dataset.add });
          await reload();
          const wrap = body.querySelector("#ds-add-wrap");
          if (wrap) wrap.open = true;
          const m2 = body.querySelector("#ds-add-msg");
          if (m2) m2.textContent = `${btn.dataset.add === "pin" ? "Pinned" : "Boosted"} “${r.label}”.`;
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
        }
      })
    );
  });
}
