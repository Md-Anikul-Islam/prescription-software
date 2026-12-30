const JOURNEY = ["LEAD", "DEMO", "TRIAL", "CONFIRMED", "REGULAR", "IRREGULAR", "CHURNED", "WON_BACK"];

const STATUS_LABEL = {
  LEAD: "Lead",
  DEMO: "Demo",
  TRIAL: "Trial",
  CONFIRMED: "Confirmed",
  REGULAR: "Regular",
  IRREGULAR: "Irregular",
  CHURNED: "Churned",
  WON_BACK: "Won back",
};

const STATUS_HELP = {
  LEAD: "Name came in. Call and book a demo.",
  DEMO: "Demo is booked or done. Offer a trial.",
  TRIAL: "Trial is running. Call on days 2, 7, and 12.",
  CONFIRMED: "First payment is in. Setup and training.",
  REGULAR: "Wrote prescriptions on 8 or more of the last 14 days.",
  IRREGULAR: "Active on 1 to 7 of those days. Call center checks in.",
  CHURNED: "No use for 30 days, or unpaid 15 days after expiry.",
  WON_BACK: "The clinic started again after churn.",
};

const ROLE_LABEL = {
  SALES: "Sales",
  AGENT: "Agent",
  CALL_CENTER: "Call center",
  SUPPORT: "Support",
  ANALYTICS: "Analytics",
  BILLING: "Billing",
};

const ROLE_HELP = {
  SALES: "Adds leads, books demos, and follows trials. A sales manager sees every lead.",
  AGENT: "Brings clinics with a referral code and sees only those clinics and commission.",
  CALL_CENTER: "Works today's call list and writes the call result and follow-up date.",
  SUPPORT: "Opens tickets for login help, setup, and training.",
  ANALYTICS: "Sees totals only. No patient names or clinic contact lists.",
  BILLING: "Checks subscriptions and confirms payments. Plan prices stay with Super admin.",
};

const ROLE_VIEWS = {
  SUPER_ADMIN: ["dashboard", "company-work", "company-calls", "company-tickets", "company-billing", "company-analytics", "company-staff"],
  ADMIN: ["dashboard", "company-work", "company-calls", "company-tickets", "company-billing", "company-analytics", "company-staff"],
  SALES: ["dashboard", "company-work", "company-calls"],
  AGENT: ["dashboard", "company-work"],
  CALL_CENTER: ["dashboard", "company-calls", "company-work"],
  SUPPORT: ["dashboard", "company-tickets", "company-work"],
  ANALYTICS: ["dashboard", "company-analytics"],
  BILLING: ["dashboard", "company-billing", "company-work"],
};

export const COMPANY_ROLES = ["SALES", "AGENT", "CALL_CENTER", "SUPPORT", "ANALYTICS", "BILLING"];

const workUi = { q: "", status: "" };

export function isCompanyRole(role) {
  return COMPANY_ROLES.includes(role);
}

export function companyViewsFor(user) {
  if (!user) return [];
  if (user.role === "ADMIN" && user.clinicId) return [];
  return ROLE_VIEWS[user.role] || [];
}

function statusLabel(status) {
  return STATUS_LABEL[status] || status || "—";
}

function statusPill(status) {
  const s = String(status || "");
  const cls =
    s === "REGULAR" || s === "CONFIRMED" || s === "WON_BACK" || s === "ACTIVE" || s === "PAID" || s === "RESOLVED"
      ? "ok"
      : s === "LEAD" || s === "DEMO" || s === "TRIAL" || s === "PENDING" || s === "OPEN" || s === "IN_PROGRESS"
        ? "warn"
        : s === "CHURNED" || s === "IRREGULAR" || s === "PAST_DUE" || s === "CANCELLED"
          ? "bad"
          : "";
  const label =
    STATUS_LABEL[s] ||
    { ACTIVE: "Active", PENDING: "Waiting for payment", PAST_DUE: "Past due", CANCELLED: "Cancelled", PAID: "Paid", OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Done" }[s] ||
    s ||
    "—";
  return `<span class="pill ${cls}">${label}</span>`;
}

function dayValue(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function whenLabel(value) {
  if (!value) return "Not set";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Not set";
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function statusOptions(selected) {
  return JOURNEY.map((s) => `<option value="${s}" ${s === selected ? "selected" : ""}>${STATUS_LABEL[s]}</option>`).join("");
}

function help(ctx, title, text) {
  return ctx.infoTipHtml ? ctx.infoTipHtml(title, text) : "";
}

function head(ctx, title, lede, helpText) {
  if (ctx.pageHead) return ctx.pageHead(title, lede, helpText);
  return `<div class="bar"><h2>${title}</h2><p class="muted small">${lede || ""}</p></div>`;
}

function callReason(row) {
  if (row.status === "LEAD") return "New lead. Call and book a demo.";
  if (row.status === "TRIAL" && row.trialDay) return `Trial day ${row.trialDay}. Call on days 2, 7, and 12.`;
  if (row.status === "IRREGULAR") return "Irregular use. Call center checks in.";
  if (row.status === "CHURNED") return "Churned. Record the reason and try to win back.";
  if (row.followUpAt) return "Follow-up date is due.";
  return row.nextAction || "Open and update the record.";
}

export async function renderCompanyHome(ctx) {
  const el = document.getElementById("view-dashboard");
  try {
    const summary = await ctx.api("/company/summary");
    if (ctx.user.role === "ANALYTICS") {
      el.innerHTML = analyticsHtml(summary, ctx);
      return;
    }
    const counts = summary.counts || {};
    el.innerHTML = `
      ${head(ctx, "Today's desk", "Start with the step that needs a call or a follow-up.", "Each number is how many doctors are on that step. Open Doctor journey to work a record. Changing a step does not lock the clinic app.")}
      <div class="stats">
        ${JOURNEY.map((s) => `<div class="stat"><div class="k">${STATUS_LABEL[s]}</div><div class="v">${counts[s] || 0}</div></div>`).join("")}
      </div>
      <div class="card">
        <p>Open tickets: <strong>${summary.openTickets || 0}</strong>. Calls due: <strong>${summary.dueCalls || 0}</strong>.</p>
        ${summary.referralCode ? `<p>Your referral code: <strong>${ctx.escHtml(summary.referralCode)}</strong>. A clinic can type this when they register on the store.</p>` : ""}
        <p class="muted small">Use the menu on the left. Doctor journey is the list. Today's calls is the work for today.</p>
      </div>`;
  } catch (err) {
    el.innerHTML = `${head(ctx, "Today's desk", "", "")}<p class="error">${ctx.escHtml(err.message)}</p>`;
  }
}

function analyticsHtml(data, ctx) {
  const journey = data.journey || {};
  const usage = data.usage14 || {};
  const escHtml = ctx.escHtml;
  return `
    ${head(ctx, "Analytics", "Totals only. This page does not show patient names or clinic phone numbers.", "Use these totals to see growth, trial movement, and churn. Open a clinic record from another desk if you need a name.")}
    <div class="stats">
      <div class="stat"><div class="k">Clinics</div><div class="v">${data.clinics || 0}</div></div>
      <div class="stat"><div class="k">Doctors on the journey</div><div class="v">${data.companyDoctors || 0}</div></div>
      <div class="stat"><div class="k">Signed prescriptions, 14 days</div><div class="v">${data.signedPrescriptions14 || 0}</div></div>
      <div class="stat"><div class="k">Paid payments</div><div class="v">${data.paidPayments || 0}</div></div>
    </div>
    <div class="card">
      <h3>Doctor journey ${help(ctx, "Journey totals", "Lead is a new name. Confirmed means the first payment arrived. Regular means 8 or more prescription days in the last 14.")}</h3>
      <p>${JOURNEY.map((s) => `${escHtml(STATUS_LABEL[s])}: ${journey[s] || 0}`).join(" · ")}</p>
    </div>
    <div class="card">
      <h3>Use in the last 14 days</h3>
      <p>Regular, 8 or more days: ${usage.regular || 0}. Irregular, 1 to 7 days: ${usage.irregular || 0}. No prescription days: ${usage.idle || 0}.</p>
    </div>`;
}

export async function renderCompanyView(view, ctx) {
  if (view === "company-work") return renderWork(ctx);
  if (view === "company-calls") return renderCalls(ctx);
  if (view === "company-tickets") return renderTickets(ctx);
  if (view === "company-billing") return renderBilling(ctx);
  if (view === "company-analytics") return renderAnalytics(ctx);
  if (view === "company-staff") return renderStaff(ctx);
}

async function renderWork(ctx) {
  const el = document.getElementById("view-company-work");
  const canCreate = ["SUPER_ADMIN", "ADMIN", "SALES", "AGENT"].includes(ctx.user.role);
  let rows = [];
  try {
    const params = new URLSearchParams();
    if (workUi.q) params.set("q", workUi.q);
    if (workUi.status) params.set("status", workUi.status);
    rows = await ctx.api(`/company/doctors?${params}`);
  } catch (err) {
    el.innerHTML = `${head(ctx, "Doctor journey", "", "")}<p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    ${head(
      ctx,
      "Doctor journey",
      "Find the doctor, open the record, then save the next step.",
      "The path is Lead, Demo, Trial, Confirmed, Regular, Irregular, Churned, Won back. Open a row to change the step, set a follow-up, or log a call. This step is separate from clinic login."
    )}
    <div class="journey-steps" role="tablist" aria-label="Filter by step">
      <button type="button" data-step="" class="${workUi.status ? "" : "is-active"}">All</button>
      ${JOURNEY.map((s) => `<button type="button" data-step="${s}" class="${workUi.status === s ? "is-active" : ""}">${STATUS_LABEL[s]}</button>`).join("")}
    </div>
    <div class="bar company-work-bar">
      <form id="company-work-filter" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${ctx.escHtml(workUi.q)}" placeholder="Doctor, clinic, or phone" />
        </label>
        <button type="submit">Search</button>
      </form>
      ${canCreate ? `<button type="button" id="company-lead-open">Add a lead</button>` : ""}
    </div>
    <div class="card list-panel">
      <table>
        <thead><tr><th>Doctor</th><th>Clinic</th><th>Step</th><th>Next action</th><th>Owner</th><th></th></tr></thead>
        <tbody>
          ${
            rows
              .map(
                (r) => `<tr>
                  <td>${ctx.escHtml(r.doctorName)}<div class="muted small">${ctx.escHtml(r.phone || "No phone")}</div></td>
                  <td>${ctx.escHtml(r.clinicName)}</td>
                  <td>${statusPill(r.status)}${r.suggestedStatus ? `<div class="muted small">Suggested: ${statusLabel(r.suggestedStatus)}</div>` : ""}</td>
                  <td>${ctx.escHtml(r.nextAction || STATUS_HELP[r.status] || "")}</td>
                  <td>${ctx.escHtml(r.ownerName || "Unassigned")}</td>
                  <td><button type="button" data-company-open="${r.id}">Open</button>
                    ${!r.ownerId && ctx.user.role === "SALES" ? `<button type="button" class="secondary" data-company-claim="${r.id}">Take this lead</button>` : ""}</td>
                </tr>`
              )
              .join("") || `<tr><td colspan="6" class="company-empty">No doctors match this filter. Add a lead, or clear the search.</td></tr>`
          }
        </tbody>
      </table>
    </div>`;
  el.querySelector("#company-work-filter")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    workUi.q = String(new FormData(e.target).get("q") || "").trim();
    await renderWork(ctx);
  });
  el.querySelectorAll("[data-step]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      workUi.status = btn.dataset.step || "";
      await renderWork(ctx);
    });
  });
  el.querySelector("#company-lead-open")?.addEventListener("click", () => openLeadForm(ctx));
  el.querySelectorAll("[data-company-claim]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await ctx.api(`/company/doctors/${btn.dataset.companyClaim}/claim`, { method: "POST", body: "{}" });
      await renderWork(ctx);
    });
  });
  el.querySelectorAll("[data-company-open]").forEach((btn) => {
    btn.addEventListener("click", () => openDoctor(ctx, btn.dataset.companyOpen, () => renderWork(ctx)));
  });
}

function openLeadForm(ctx) {
  ctx.openModal({
    title: "Add a lead",
    subtitle: "A lead is a doctor who is not on a trial yet.",
    bodyHtml: `
      <form id="company-lead-form" class="card">
        <label><span>Doctor name</span><input name="doctorName" required /></label>
        <label><span>Clinic name</span><input name="clinicName" required /></label>
        <label><span>Phone</span><input name="phone" placeholder="01XXXXXXXXX" /></label>
        <label><span>Email</span><input name="email" type="email" /></label>
        <button type="submit">Save lead</button>
        <p id="company-lead-msg" class="muted small"></p>
      </form>`,
  });
  document.getElementById("company-lead-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById("company-lead-msg");
    try {
      await ctx.api("/company/doctors", {
        method: "POST",
        body: JSON.stringify({
          doctorName: String(fd.get("doctorName") || "").trim(),
          clinicName: String(fd.get("clinicName") || "").trim(),
          phone: String(fd.get("phone") || "").trim() || undefined,
          email: String(fd.get("email") || "").trim() || undefined,
        }),
      });
      ctx.closeModal();
      await renderWork(ctx);
    } catch (err) {
      if (msg) msg.textContent = err.message;
    }
  });
}

async function openDoctor(ctx, id, refresh) {
  const row = await ctx.api(`/company/doctors/${id}`);
  const canEdit = ["SUPER_ADMIN", "ADMIN", "SALES", "AGENT", "CALL_CENTER", "BILLING"].includes(ctx.user.role);
  const canCall = ["SUPER_ADMIN", "ADMIN", "SALES", "AGENT", "CALL_CENTER"].includes(ctx.user.role);
  ctx.openModal({
    title: row.doctorName,
    subtitle: `${row.clinicName} · ${statusLabel(row.status)}`,
    wide: true,
    bodyHtml: `
      <p>${ctx.escHtml(row.phone || "No phone")} · ${ctx.escHtml(row.email || "No email")}</p>
      <p><strong>Next action:</strong> ${ctx.escHtml(row.nextAction || STATUS_HELP[row.status] || "")}</p>
      <p class="muted small">Prescription days in the last 14: ${row.activeDays14 || 0}. ${
        row.suggestedStatus ? `Suggested step: ${statusLabel(row.suggestedStatus)}.` : "No suggested step yet."
      } ${help(ctx, "Suggested step", "The suggestion uses prescription days and payment dates. You choose the step. Saving a step does not lock the clinic app.")}</p>
      ${row.commissionBdt != null ? `<p>Commission: ৳${row.commissionBdt} ${row.commissionPaid ? "(paid)" : "(not paid yet)"}</p>` : ""}
      ${
        row.account
          ? `<div class="card"><h3>Account and devices</h3>
              <p>${ctx.escHtml(row.account.owner?.fullName || "No owner")} · ${ctx.escHtml(row.account.owner?.phone || "")}</p>
              <ul>${(row.account.devices || [])
                .map((d) => `<li>${ctx.escHtml(d.app || "App")} · ${ctx.escHtml(d.deviceName || "Device")} · ${whenLabel(d.lastUsedAt)}</li>`)
                .join("") || "<li class='muted'>No signed-in device</li>"}</ul></div>`
          : ""
      }
      ${
        canEdit
          ? `<form id="company-doctor-form" class="card">
              <h3>Update this doctor ${help(ctx, "Update the step", "Choose the current step. If the clinic stopped, write the churn reason. Follow-up is the next date someone should call.")}</h3>
              <label><span>Step</span><select name="status">${statusOptions(row.status)}</select></label>
              <label><span>Next action</span><input name="nextAction" value="${ctx.escHtml(row.nextAction || STATUS_HELP[row.status] || "")}" /></label>
              <label><span>Follow-up</span><input name="followUpAt" type="datetime-local" value="${dayValue(row.followUpAt)}" /></label>
              <label><span>Churn reason</span><input name="churnReason" value="${ctx.escHtml(row.churnReason || "")}" placeholder="Needed when the step is Churned" /></label>
              <label><span>Notes</span><textarea name="notes">${ctx.escHtml(row.notes || "")}</textarea></label>
              <button type="submit">Save</button>
              <p id="company-doctor-msg" class="muted small"></p>
            </form>`
          : ""
      }
      ${
        canCall
          ? `<form id="company-call-form" class="card">
              <h3>Log a call</h3>
              <label><span>What happened</span><input name="result" required placeholder="Reached, no answer, or demo booked" /></label>
              <label><span>Note</span><input name="note" /></label>
              <label><span>Call again on</span><input name="followUpAt" type="datetime-local" /></label>
              <button type="submit">Save call</button>
            </form>`
          : ""
      }
      <div class="card">
        <h3>Call history</h3>
        <ul>${(row.calls || [])
          .map((c) => `<li>${ctx.escHtml(c.staffName)} · ${ctx.escHtml(c.result)} · ${ctx.escHtml(c.note || "")} · ${whenLabel(c.calledAt)}</li>`)
          .join("") || "<li class='muted'>No calls yet</li>"}</ul>
      </div>`,
  });
  document.getElementById("company-doctor-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById("company-doctor-msg");
    try {
      await ctx.api(`/company/doctors/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: String(fd.get("status") || row.status),
          nextAction: String(fd.get("nextAction") || "").trim(),
          followUpAt: String(fd.get("followUpAt") || "") || undefined,
          churnReason: String(fd.get("churnReason") || ""),
          notes: String(fd.get("notes") || ""),
        }),
      });
      ctx.closeModal();
      await refresh();
    } catch (err) {
      if (msg) msg.textContent = err.message;
    }
  });
  document.getElementById("company-call-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await ctx.api(`/company/doctors/${id}/calls`, {
      method: "POST",
      body: JSON.stringify({
        result: String(fd.get("result") || "").trim(),
        note: String(fd.get("note") || "").trim() || undefined,
        followUpAt: String(fd.get("followUpAt") || "") || undefined,
      }),
    });
    ctx.closeModal();
    await refresh();
  });
}

async function renderCalls(ctx) {
  const el = document.getElementById("view-company-calls");
  let rows = [];
  try {
    rows = await ctx.api("/company/calls/today");
  } catch (err) {
    el.innerHTML = `${head(ctx, "Today's calls", "", "")}<p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    ${head(
      ctx,
      "Today's calls",
      "Open a row, call the doctor, then save what happened.",
      "This list shows new leads, trial days 2, 7, and 12, irregular clinics, churn follow-up, and any follow-up date that is due today."
    )}
    <div class="card list-panel">
      <table>
        <thead><tr><th>Doctor</th><th>Phone</th><th>Why call</th><th>Follow-up</th><th></th></tr></thead>
        <tbody>
          ${
            rows
              .map(
                (r) => `<tr>
                  <td>${ctx.escHtml(r.doctorName)}<div class="muted small">${ctx.escHtml(r.clinicName)} · ${statusLabel(r.status)}</div></td>
                  <td class="call-phone">${
                    r.phone
                      ? `<a href="tel:${ctx.escHtml(String(r.phone).replace(/[^\d+]/g, ""))}">${ctx.escHtml(r.phone)}</a>`
                      : "No phone"
                  }</td>
                  <td>${ctx.escHtml(callReason(r))}</td>
                  <td>${whenLabel(r.followUpAt)}</td>
                  <td><button type="button" data-company-open="${r.id}">Open</button></td>
                </tr>`
              )
              .join("") || `<tr><td colspan="5" class="company-empty">No calls are due today.</td></tr>`
          }
        </tbody>
      </table>
    </div>`;
  el.querySelectorAll("[data-company-open]").forEach((btn) => {
    btn.addEventListener("click", () => openDoctor(ctx, btn.dataset.companyOpen, () => renderCalls(ctx)));
  });
}

async function renderTickets(ctx) {
  const el = document.getElementById("view-company-tickets");
  let rows = [];
  let doctors = [];
  try {
    rows = await ctx.api("/company/tickets");
    doctors = await ctx.api("/company/doctors");
  } catch (err) {
    el.innerHTML = `${head(ctx, "Support tickets", "", "")}<p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    ${head(
      ctx,
      "Support tickets",
      "Open tickets are shown first. Update the status after you help.",
      "Use a ticket for login help, setup, or training. Link the doctor so Account can show the clinic owner and the last signed-in device."
    )}
    <div class="bar">
      <p class="muted small">${rows.filter((t) => t.status !== "RESOLVED").length} still open</p>
      <button type="button" id="company-ticket-open">New ticket</button>
    </div>
    <div class="card list-panel">
      ${
        rows
          .map(
            (t) => `<article class="card">
            <strong>${ctx.escHtml(t.subject)}</strong> ${statusPill(t.status)}
            <p class="muted small">${ctx.escHtml(t.doctor?.doctorName || "No doctor linked")} · ${ctx.escHtml(t.detail || "No detail")}</p>
            <form data-ticket="${t.id}" class="list-toolbar">
              <label><span>Status</span>
                <select name="status">
                  <option value="OPEN" ${t.status === "OPEN" ? "selected" : ""}>Open</option>
                  <option value="IN_PROGRESS" ${t.status === "IN_PROGRESS" ? "selected" : ""}>In progress</option>
                  <option value="RESOLVED" ${t.status === "RESOLVED" ? "selected" : ""}>Done</option>
                </select>
              </label>
              <label class="grow"><span>Note</span><input name="note" placeholder="What you did" /></label>
              <button type="submit">Save</button>
              ${t.doctorId ? `<button type="button" class="secondary" data-company-open="${t.doctorId}">Account</button>` : ""}
            </form>
          </article>`
          )
          .join("") || `<p class="company-empty">No tickets yet. Use New ticket when a clinic asks for help.</p>`
      }
    </div>`;
  el.querySelector("#company-ticket-open")?.addEventListener("click", () => {
    ctx.openModal({
      title: "New ticket",
      subtitle: "Link the doctor if you know which clinic asked for help.",
      bodyHtml: `
        <form id="company-ticket-form">
          <label><span>Subject</span><input name="subject" required placeholder="Cannot sign in" /></label>
          <label><span>Detail</span><textarea name="detail"></textarea></label>
          <label><span>Doctor</span>
            <select name="doctorId">
              <option value="">No linked doctor</option>
              ${doctors.map((d) => `<option value="${d.id}">${ctx.escHtml(d.doctorName)} · ${ctx.escHtml(d.clinicName)}</option>`).join("")}
            </select>
          </label>
          <button type="submit">Open ticket</button>
        </form>`,
    });
    document.getElementById("company-ticket-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await ctx.api("/company/tickets", {
        method: "POST",
        body: JSON.stringify({
          subject: String(fd.get("subject") || "").trim(),
          detail: String(fd.get("detail") || "").trim() || undefined,
          doctorId: String(fd.get("doctorId") || "") || undefined,
        }),
      });
      ctx.closeModal();
      await renderTickets(ctx);
    });
  });
  el.querySelectorAll("form[data-ticket]").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      await ctx.api(`/company/tickets/${form.dataset.ticket}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: String(fd.get("status") || ""),
          note: String(fd.get("note") || "").trim() || undefined,
        }),
      });
      await renderTickets(ctx);
    });
  });
  el.querySelectorAll("[data-company-open]").forEach((btn) => {
    btn.addEventListener("click", () => openDoctor(ctx, btn.dataset.companyOpen, () => renderTickets(ctx)));
  });
}

async function renderBilling(ctx) {
  const el = document.getElementById("view-company-billing");
  let subs = [];
  let payments = [];
  try {
    subs = await ctx.api("/billing/subscriptions");
    payments = await ctx.api("/billing/payments");
  } catch (err) {
    el.innerHTML = `${head(ctx, "Company billing", "", "")}<p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    ${head(
      ctx,
      "Company billing",
      "Confirm a payment after the money is received. Plan prices stay on the Plans page.",
      "Waiting for payment and past due clinics can be confirmed here. Confirming starts or renews the clinic plan. This does not change the doctor journey step by itself."
    )}
    <div class="card list-panel">
      <h3>Subscriptions</h3>
      <table>
        <thead><tr><th>Clinic</th><th>Plan</th><th>Status</th><th>Paid until</th><th></th></tr></thead>
        <tbody>
          ${
            subs
              .map(
                (s) => `<tr>
                <td>${ctx.escHtml(s.clinic?.name || "")}</td>
                <td>${ctx.escHtml(s.plan?.name || "")}</td>
                <td>${statusPill(s.status)}</td>
                <td>${s.currentPeriodEnd ? String(s.currentPeriodEnd).slice(0, 10) : "—"}</td>
                <td>${s.status !== "ACTIVE" ? `<button type="button" data-activate="${s.id}">Confirm payment</button>` : `<span class="muted small">Active</span>`}</td>
              </tr>`
              )
              .join("") || `<tr><td colspan="5" class="company-empty">No subscriptions yet.</td></tr>`
          }
        </tbody>
      </table>
    </div>
    <div class="card list-panel">
      <h3>Payments</h3>
      <table>
        <thead><tr><th>Clinic</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead>
        <tbody>
          ${
            payments
              .map(
                (p) => `<tr>
                <td>${ctx.escHtml(p.clinic?.name || "")}</td>
                <td>৳${p.amountBdt}</td>
                <td>${statusPill(p.status)}</td>
                <td>${ctx.escHtml(p.tranId || "")}</td>
              </tr>`
              )
              .join("") || `<tr><td colspan="4" class="company-empty">No payments yet.</td></tr>`
          }
        </tbody>
      </table>
    </div>`;
  el.querySelectorAll("[data-activate]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!window.confirm("Confirm this payment and turn the clinic plan on?")) return;
      await ctx.api(`/billing/subscriptions/${btn.dataset.activate}/activate`, {
        method: "POST",
        body: JSON.stringify({ paymentNote: "Confirmed by billing" }),
      });
      await renderBilling(ctx);
    });
  });
}

async function renderAnalytics(ctx) {
  const el = document.getElementById("view-company-analytics");
  try {
    const data = await ctx.api("/company/analytics");
    el.innerHTML = analyticsHtml(data, ctx);
  } catch (err) {
    el.innerHTML = `${head(ctx, "Analytics", "", "")}<p class="error">${ctx.escHtml(err.message)}</p>`;
  }
}

async function renderStaff(ctx) {
  const el = document.getElementById("view-company-staff");
  let rows = [];
  try {
    rows = await ctx.api("/company/staff");
  } catch (err) {
    el.innerHTML = `${head(ctx, "Company staff", "", "")}<p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    ${head(
      ctx,
      "Company staff",
      "These people work for the company. They are not clinic doctors or assistants.",
      "Choose the job first. Sales manager can see every lead. An agent gets a referral code. Leave the referral code empty and the system will make one."
    )}
    <div class="bar">
      <p class="muted small">${rows.length} staff account${rows.length === 1 ? "" : "s"}</p>
      <button type="button" id="company-staff-open">Add staff</button>
    </div>
    <div class="card list-panel">
      <table>
        <thead><tr><th>Name</th><th>Job</th><th>Sign-in</th><th>Referral code</th></tr></thead>
        <tbody>
          ${
            rows
              .map(
                (u) => `<tr>
                <td>${ctx.escHtml(u.fullName)}</td>
                <td>${ctx.escHtml(ROLE_LABEL[u.role] || u.role)}${u.companyManager ? " · manager" : ""}</td>
                <td>${ctx.escHtml(u.email || u.phone || "")}</td>
                <td>${ctx.escHtml(u.referralCode || "—")}</td>
              </tr>`
              )
              .join("") || `<tr><td colspan="4" class="company-empty">No company staff yet. Add the first person with Add staff.</td></tr>`
          }
        </tbody>
      </table>
    </div>`;
  el.querySelector("#company-staff-open")?.addEventListener("click", () => {
    ctx.openModal({
      title: "Add staff",
      subtitle: "They will sign in to this admin panel with the email and password you set.",
      bodyHtml: `
        <form id="company-staff-form">
          <label><span>Full name</span><input name="fullName" required /></label>
          <label><span>Email</span><input name="email" type="email" required /></label>
          <label><span>Phone</span><input name="phone" /></label>
          <label><span>Password</span><input name="password" type="password" minlength="6" required /></label>
          <label><span>Job</span>
            <select name="role" id="company-staff-role">
              ${COMPANY_ROLES.map((r) => `<option value="${r}">${ROLE_LABEL[r]}</option>`).join("")}
            </select>
          </label>
          <p id="company-staff-role-help" class="muted small">${ROLE_HELP.SALES}</p>
          <label><span>Sales manager</span><input name="companyManager" type="checkbox" /></label>
          <label><span>Referral code</span><input name="referralCode" placeholder="Agents only. Leave empty to create one." /></label>
          <button type="submit">Create staff</button>
          <p id="company-staff-msg" class="muted small"></p>
        </form>`,
    });
    document.getElementById("company-staff-role")?.addEventListener("change", (e) => {
      const helpEl = document.getElementById("company-staff-role-help");
      if (helpEl) helpEl.textContent = ROLE_HELP[e.target.value] || "";
    });
    document.getElementById("company-staff-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const msg = document.getElementById("company-staff-msg");
      try {
        await ctx.api("/users", {
          method: "POST",
          body: JSON.stringify({
            fullName: String(fd.get("fullName") || "").trim(),
            email: String(fd.get("email") || "").trim(),
            phone: String(fd.get("phone") || "").trim() || undefined,
            password: String(fd.get("password") || ""),
            role: String(fd.get("role") || ""),
            companyManager: fd.get("companyManager") === "on",
            referralCode: String(fd.get("referralCode") || "").trim() || undefined,
          }),
        });
        ctx.closeModal();
        await renderStaff(ctx);
      } catch (err) {
        if (msg) msg.textContent = err.message;
      }
    });
  });
}
