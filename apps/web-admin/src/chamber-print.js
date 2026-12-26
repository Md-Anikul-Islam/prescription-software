/**
 * The print profile a chamber's doctors share: used by every doctor there who
 * has no default of their own. It is a copy of a profile one of them made in
 * the doctor app, so the layout editor stays in one place.
 */
let openId = "";

export async function openChamberPrint(ctx, box, chamber) {
  openId = chamber.id;
  box.hidden = false;
  box.innerHTML = `<p class="muted">Loading…</p>`;
  box.scrollIntoView({ block: "nearest" });
  await show(ctx, box, chamber, () => ctx.api(`/admin/print-profiles?chamberId=${encodeURIComponent(chamber.id)}`));
}

async function show(ctx, box, chamber, load) {
  const esc = ctx.escHtml;
  let data;
  try {
    data = await load();
  } catch (err) {
    if (openId === chamber.id) box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }
  // Another chamber was opened while this one was loading.
  if (openId !== chamber.id) return;
  const { current, sources } = data;
  box.innerHTML = `
    <div class="panel-head">
      <h3>Print profile — ${esc(chamber.name)}</h3>
      <p class="muted small">Doctors here who have not made their own print profile print with this one. Doctor name, signature and chamber details are filled in for each doctor.</p>
    </div>
    <p>${
      current
        ? `Now: <strong>${esc(current.name)}</strong> · set ${esc(new Date(current.updatedAt).toLocaleDateString())}`
        : "Now: the standard layout (no shared profile set)."
    }</p>
    ${
      sources.length
        ? `<form id="chamber-print-form" class="form-grid form-grid-4">
      <label class="span-2"><span>Copy from a doctor’s profile</span>
        <select name="profileId">${sources
          .map((s) => `<option value="${esc(s.id)}">${esc(s.doctorName)} · ${esc(s.name)}${s.isDefault ? " (their default)" : ""}</option>`)
          .join("")}</select>
      </label>
      <div class="panel-actions form-grid-actions">
        <button type="submit" class="btn-primary">${current ? "Replace" : "Set for this chamber"}</button>
      </div>
    </form>
    <p class="muted small">Check the profile first: a name, phone number or image typed or added by that doctor is copied too.</p>`
        : `<p class="muted">No doctor in this chamber has a print profile yet. Ask one to make it in the doctor app under Print profiles.</p>`
    }
    <div class="panel-actions">
      ${current ? `<button type="button" class="secondary" id="chamber-print-clear">Remove shared profile</button>` : ""}
      <button type="button" class="secondary" id="chamber-print-close">Close</button>
    </div>`;

  box.querySelector("#chamber-print-close").addEventListener("click", () => {
    openId = "";
    box.hidden = true;
    box.innerHTML = "";
  });
  box.querySelector("#chamber-print-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const profileId = String(new FormData(e.target).get("profileId"));
    e.target.querySelector("button").disabled = true;
    void show(ctx, box, chamber, () =>
      ctx.api("/admin/print-profiles/default", { method: "PUT", body: JSON.stringify({ chamberId: chamber.id, profileId }) })
    );
  });
  box.querySelector("#chamber-print-clear")?.addEventListener("click", (e) => {
    if (!window.confirm(`Remove the shared print profile of ${chamber.name}? Doctors without their own go back to the standard layout.`)) return;
    e.target.disabled = true;
    void show(ctx, box, chamber, () => ctx.api(`/admin/print-profiles/default?chamberId=${encodeURIComponent(chamber.id)}`, { method: "DELETE" }));
  });
}
