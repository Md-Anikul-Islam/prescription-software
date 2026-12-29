/**
 * Print profiles of a chamber: set up one doctor's own profiles for them, or
 * choose the profile shared by every doctor there who has no default of their own.
 */
let openId = "";
let closeEditor = null;

export function closeChamberPrintEditor() {
  closeEditor?.();
}

/** Only the routes of one doctor's profiles pass through. */
const ALLOWED = /^\/print-profiles(?:\/[\w-]+(?:\/default)?|\?chamberId=[\w-]+)?$/;

/** Opens the doctor app's print profile pages full screen, for one doctor. */
function openEditor(ctx, chamber, doctor, after) {
  closeChamberPrintEditor();
  const esc = ctx.escHtml;
  const shell = document.createElement("div");
  shell.className = "chamber-print-editor";
  shell.setAttribute("role", "dialog");
  shell.setAttribute("aria-modal", "true");
  shell.setAttribute("aria-label", `Print profiles for ${doctor.fullName}`);
  shell.innerHTML = `
    <header class="chamber-print-editor-head">
      <div><strong>Print profiles for ${esc(doctor.fullName)}</strong>
        <span class="muted small">What you save here is what this doctor sees and prints in their app.</span></div>
      <button type="button" class="secondary">Close</button>
    </header>
    <iframe title="Print profiles for ${esc(doctor.fullName)}" src="./print-admin.html"></iframe>`;
  const frame = shell.querySelector("iframe");
  const base = `/admin/print-profiles/doctors/${encodeURIComponent(doctor.id)}`;
  const origin = location.protocol === "file:" ? "*" : location.origin;
  const post = (message) => frame.contentWindow?.postMessage({ ...message, channel: "cos-print-admin" }, origin);
  let ready = false;
  let changed = false;

  const finish = () => {
    closeEditor();
    after(changed);
  };
  const onMessage = async (e) => {
    if (e.source !== frame.contentWindow || e.data?.channel !== "cos-print-admin") return;
    const m = e.data;
    if (m.type === "ready") {
      ready = true;
      post({ type: "start", chamberId: chamber.id });
    } else if (m.type === "closed") {
      finish();
    } else if (m.type === "request") {
      const path = m.path === "/context" ? "/print-profiles/context" : String(m.path);
      try {
        if (!ALLOWED.test(path) || !["GET", "POST", "PATCH", "DELETE"].includes(m.method)) throw new Error("Not allowed");
        const data = await ctx.api(base + path.slice("/print-profiles".length), {
          method: m.method,
          ...(m.body ? { body: m.body } : {}),
        });
        if (m.method !== "GET") changed = true;
        post({ type: "reply", id: m.id, data });
      } catch (err) {
        post({ type: "reply", id: m.id, error: err.message || "Request failed" });
      }
    }
  };
  window.addEventListener("message", onMessage);
  shell.querySelector("button").addEventListener("click", () => (ready ? post({ type: "close" }) : finish()));
  closeEditor = () => {
    window.removeEventListener("message", onMessage);
    shell.remove();
    closeEditor = null;
  };
  document.body.appendChild(shell);
  frame.focus();
}

function printModalBox(chamberId) {
  return document.querySelector(`#admin-modal[data-print-chamber="${CSS.escape(chamberId)}"] .admin-modal-body`);
}

export async function openChamberPrint(ctx, chamber) {
  openId = chamber.id;
  const modal = ctx.openModal({
    title: `Print profiles — ${chamber.name}`,
    subtitle: "Set up or change a doctor's prescription layout for them: paper, header, patient details, body, footer and signature.",
    wide: true,
    bodyHtml: `<p class="muted">Loading…</p>`,
  });
  modal.dataset.printChamber = chamber.id;
  await show(ctx, modal.querySelector(".admin-modal-body"), chamber, () =>
    ctx.api(`/admin/print-profiles?chamberId=${encodeURIComponent(chamber.id)}`)
  );
}

async function show(ctx, box, chamber, load) {
  const esc = ctx.escHtml;
  if (!box) return;
  let data;
  try {
    data = await load();
  } catch (err) {
    const live = printModalBox(chamber.id) || box;
    if (openId === chamber.id && live) live.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    return;
  }
  // Another chamber was opened while this one was loading.
  if (openId !== chamber.id) return;
  box = printModalBox(chamber.id) || box;
  if (!box) return;
  const { current, sources, doctors } = data;
  const loadAgain = () => ctx.api(`/admin/print-profiles?chamberId=${encodeURIComponent(chamber.id)}`);
  const doctorRows = (doctors || [])
    .map(
      (d) => `<tr>
        <td><strong>${esc(d.fullName)}</strong>${d.isActive ? "" : ' <span class="muted small">(locked)</span>'}<br /><span class="muted small">${esc([d.specialty, d.bmdcNumber].filter(Boolean).join(" · "))}</span></td>
        <td>${d.profileCount || "None"}</td>
        <td>${esc(d.defaultProfile || (current ? `${current.name} (shared)` : "Standard layout"))}</td>
        <td class="nowrap" style="text-align:right"><button type="button" class="${d.profileCount ? "secondary" : "btn-primary"}" data-print-doctor="${esc(d.id)}" aria-label="Print profiles for ${esc(d.fullName)}">${d.profileCount ? "Manage profiles" : "Set up profile"}</button></td>
      </tr>`
    )
    .join("");
  box.innerHTML = `
    ${
      !doctors
        ? `<p class="error">This server cannot edit doctors' print profiles yet. Update the API to use this.</p>`
        : doctors.length
          ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Doctor</th><th>Profiles</th><th>Prints with</th><th></th></tr></thead>
        <tbody>${doctorRows}</tbody></table></div>`
          : `<p class="muted">No doctors are assigned to this chamber yet.</p>`
    }
    <div class="panel-head chamber-print-shared">
      <h3>Shared chamber profile</h3>
      <p class="muted small">Doctors here who have not made their own print profile print with this one. Doctor name and chamber details are filled in for each doctor.</p>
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
    <p class="muted small">Check the profile first: a name, phone number or image typed or added by that doctor is copied too. A signature saved in the profile is left out.</p>`
        : `<p class="muted">No doctor in this chamber has a print profile to copy yet.</p>`
    }
    ${current ? `<div class="panel-actions"><button type="button" class="secondary" id="chamber-print-clear">Remove shared profile</button></div>` : ""}`;

  box.querySelectorAll("[data-print-doctor]").forEach((btn) => {
    const id = btn.dataset.printDoctor;
    btn.addEventListener("click", () =>
      openEditor(ctx, chamber, doctors.find((d) => d.id === id), async (changed) => {
        if (changed && openId === chamber.id) await show(ctx, box, chamber, loadAgain);
        box.querySelector(`[data-print-doctor="${id}"]`)?.focus();
      })
    );
  });

  box.querySelector("#chamber-print-close")?.addEventListener("click", () => {
    openId = "";
    ctx.closeModal?.();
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
