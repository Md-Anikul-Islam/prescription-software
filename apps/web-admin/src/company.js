const JOURNEY = ["LEAD", "DEMO", "TRIAL", "CONFIRMED", "REGULAR", "IRREGULAR", "CHURNED", "WON_BACK"];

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

export function isCompanyRole(role) {
  return COMPANY_ROLES.includes(role);
}

export function companyViewsFor(user) {
  if (!user) return [];
  if (user.role === "ADMIN" && user.clinicId) return [];
  return ROLE_VIEWS[user.role] || [];
}

function dayValue(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 16);
}

function statusOptions(selected) {
  return JOURNEY.map((s) => `<option value="${s}" ${s === selected ? "selected" : ""}>${s}</option>`).join("");
}

export async function renderCompanyHome(ctx) {
  const el = document.getElementById("view-dashboard");
  try {
    const summary = await ctx.api("/company/summary");
    if (ctx.user.role === "ANALYTICS") {
      el.innerHTML = analyticsHtml(summary, ctx.escHtml);
      return;
    }
    const counts = summary.counts || {};
    el.innerHTML = `
      <div class="bar">
        <h2>Company desk</h2>
        <p class="muted small">Sales, agents, call center, support, analytics, and billing work here. Clinic doctor login is separate from this journey.</p>
      </div>
      <div class="stats">
        ${JOURNEY.map((s) => `<div class="stat"><div class="k">${s}</div><div class="v">${counts[s] || 0}</div></div>`).join("")}
      </div>
      <p class="muted small">Open tickets: ${summary.openTickets || 0}. Due calls: ${summary.dueCalls || 0}.${
        summary.referralCode ? ` Your referral code: <strong>${ctx.escHtml(summary.referralCode)}</strong>` : ""
      }</p>`;
  } catch (err) {
    el.innerHTML = `<div class="bar"><h2>Company desk</h2></div><p class="error">${ctx.escHtml(err.message)}</p>`;
  }
}

function analyticsHtml(data, escHtml) {
  const journey = data.journey || {};
  const usage = data.usage14 || {};
  return `
    <div class="bar">
      <h2>Analytics</h2>
      <p class="muted small">Totals only. No patient names, prescriptions, or clinic contact lists.</p>
    </div>
    <div class="stats">
      <div class="stat"><div class="k">Clinics</div><div class="v">${data.clinics || 0}</div></div>
      <div class="stat"><div class="k">Journey records</div><div class="v">${data.companyDoctors || 0}</div></div>
      <div class="stat"><div class="k">Signed Rx, 14 days</div><div class="v">${data.signedPrescriptions14 || 0}</div></div>
      <div class="stat"><div class="k">Paid payments</div><div class="v">${data.paidPayments || 0}</div></div>
    </div>
    <div class="card">
      <h3>Doctor journey</h3>
      <p>${JOURNEY.map((s) => `${escHtml(s)}: ${journey[s] || 0}`).join(" · ")}</p>
    </div>
    <div class="card">
      <h3>Usage, last 14 days</h3>
      <p>Regular (8+ days): ${usage.regular || 0}. Irregular (1–7): ${usage.irregular || 0}. Idle: ${usage.idle || 0}.</p>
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
    rows = await ctx.api("/company/doctors");
  } catch (err) {
    el.innerHTML = `<div class="bar"><h2>Doctor journey</h2></div><p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    <div class="bar">
      <h2>Doctor journey</h2>
      <p class="muted small">Lead → Demo → Trial → Confirmed → Regular → Irregular → Churned → Won back. Changing this status does not lock the clinic app.</p>
    </div>
    ${
      canCreate
        ? `<form id="company-lead-form" class="card">
            <h3>Add a lead</h3>
            <div class="form-grid">
              <label><span>Doctor name</span><input name="doctorName" required /></label>
              <label><span>Clinic name</span><input name="clinicName" required /></label>
              <label><span>Phone</span><input name="phone" /></label>
              <label><span>Email</span><input name="email" type="email" /></label>
            </div>
            <button type="submit">Save lead</button>
            <p id="company-lead-msg" class="muted small"></p>
          </form>`
        : ""
    }
    <div class="card list-panel">
      <table>
        <thead><tr><th>Doctor</th><th>Clinic</th><th>Status</th><th>Next action</th><th>Owner</th><th></th></tr></thead>
        <tbody>
          ${
            rows
              .map(
                (r) => `<tr>
                  <td>${ctx.escHtml(r.doctorName)}<div class="muted small">${ctx.escHtml(r.phone || "")}</div></td>
                  <td>${ctx.escHtml(r.clinicName)}</td>
                  <td>${ctx.escHtml(r.status)}${r.suggestedStatus ? `<div class="muted small">Suggested: ${ctx.escHtml(r.suggestedStatus)}</div>` : ""}</td>
                  <td>${ctx.escHtml(r.nextAction || "")}</td>
                  <td>${ctx.escHtml(r.ownerName || "Unassigned")}</td>
                  <td><button type="button" data-company-open="${r.id}">Open</button>
                    ${!r.ownerId && ctx.user.role === "SALES" ? `<button type="button" data-company-claim="${r.id}">Claim</button>` : ""}</td>
                </tr>`
              )
              .join("") || `<tr><td colspan="6" class="muted">No journey records yet.</td></tr>`
          }
        </tbody>
      </table>
    </div>`;
  el.querySelector("#company-lead-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = el.querySelector("#company-lead-msg");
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
      await renderWork(ctx);
    } catch (err) {
      if (msg) msg.textContent = err.message;
    }
  });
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

async function openDoctor(ctx, id, refresh) {
  const row = await ctx.api(`/company/doctors/${id}`);
  const canEdit = ["SUPER_ADMIN", "ADMIN", "SALES", "AGENT", "CALL_CENTER", "BILLING"].includes(ctx.user.role);
  const canCall = ["SUPER_ADMIN", "ADMIN", "SALES", "AGENT", "CALL_CENTER"].includes(ctx.user.role);
  ctx.openModal({
    title: row.doctorName,
    subtitle: `${row.clinicName} · ${row.status}`,
    wide: true,
    bodyHtml: `
      <p class="muted small">${ctx.escHtml(row.phone || "No phone")} · ${ctx.escHtml(row.email || "No email")}</p>
      <p>Next action: ${ctx.escHtml(row.nextAction || "")}</p>
      <p class="muted small">Active prescription days in the last 14: ${row.activeDays14 || 0}. Suggested status: ${ctx.escHtml(row.suggestedStatus || "none")}.</p>
      ${row.commissionBdt != null ? `<p>Commission: ৳${row.commissionBdt} ${row.commissionPaid ? "(paid)" : "(unpaid)"}</p>` : ""}
      ${
        row.account
          ? `<div class="card"><h3>Account and devices</h3>
              <p>${ctx.escHtml(row.account.owner?.fullName || "No owner")} · ${ctx.escHtml(row.account.owner?.phone || "")}</p>
              <ul>${(row.account.devices || [])
                .map((d) => `<li>${ctx.escHtml(d.app || "app")} · ${ctx.escHtml(d.deviceName || "device")} · ${ctx.escHtml(String(d.lastUsedAt || ""))}</li>`)
                .join("") || "<li class='muted'>No signed-in device</li>"}</ul></div>`
          : ""
      }
      ${
        canEdit
          ? `<form id="company-doctor-form" class="card">
              <label><span>Status</span><select name="status">${statusOptions(row.status)}</select></label>
              <label><span>Follow-up</span><input name="followUpAt" type="datetime-local" value="${dayValue(row.followUpAt)}" /></label>
              <label><span>Churn reason</span><input name="churnReason" value="${ctx.escHtml(row.churnReason || "")}" /></label>
              <label><span>Notes</span><textarea name="notes">${ctx.escHtml(row.notes || "")}</textarea></label>
              <button type="submit">Save journey</button>
              <p id="company-doctor-msg" class="muted small"></p>
            </form>`
          : ""
      }
      ${
        canCall
          ? `<form id="company-call-form" class="card">
              <h3>Log a call</h3>
              <label><span>Result</span><input name="result" required placeholder="Reached, no answer, demo booked" /></label>
              <label><span>Note</span><input name="note" /></label>
              <label><span>Follow-up</span><input name="followUpAt" type="datetime-local" /></label>
              <button type="submit">Save call</button>
            </form>`
          : ""
      }
      <div class="card">
        <h3>Call history</h3>
        <ul>${(row.calls || [])
          .map((c) => `<li>${ctx.escHtml(c.staffName)} · ${ctx.escHtml(c.result)} · ${ctx.escHtml(c.note || "")}</li>`)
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
    el.innerHTML = `<div class="bar"><h2>Call list</h2></div><p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    <div class="bar">
      <h2>Daily call list</h2>
      <p class="muted small">Leads, trial days 2 / 7 / 12, irregular clinics, churn follow-up, and any follow-up date that is due.</p>
    </div>
    <div class="card list-panel">
      <table>
        <thead><tr><th>Doctor</th><th>Contact</th><th>Status</th><th>Follow-up</th><th></th></tr></thead>
        <tbody>
          ${
            rows
              .map(
                (r) => `<tr>
                  <td>${ctx.escHtml(r.doctorName)}<div class="muted small">${ctx.escHtml(r.clinicName)}</div></td>
                  <td>${ctx.escHtml(r.phone || "")}</td>
                  <td>${ctx.escHtml(r.status)}${r.trialDay ? ` · day ${r.trialDay}` : ""}</td>
                  <td>${ctx.escHtml(r.followUpAt ? String(r.followUpAt).slice(0, 16) : "Due")}</td>
                  <td><button type="button" data-company-open="${r.id}">Open</button></td>
                </tr>`
              )
              .join("") || `<tr><td colspan="5" class="muted">No calls due.</td></tr>`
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
    el.innerHTML = `<div class="bar"><h2>Support tickets</h2></div><p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    <div class="bar">
      <h2>Support tickets</h2>
      <p class="muted small">Login help, setup, and training. Open a linked doctor to see account and device details.</p>
    </div>
    <form id="company-ticket-form" class="card">
      <h3>New ticket</h3>
      <label><span>Subject</span><input name="subject" required /></label>
      <label><span>Detail</span><textarea name="detail"></textarea></label>
      <label><span>Doctor journey</span>
        <select name="doctorId">
          <option value="">No linked doctor</option>
          ${doctors.map((d) => `<option value="${d.id}">${ctx.escHtml(d.doctorName)} · ${ctx.escHtml(d.clinicName)}</option>`).join("")}
        </select>
      </label>
      <button type="submit">Open ticket</button>
    </form>
    <div class="card list-panel">
      ${rows
        .map(
          (t) => `<article class="card">
            <strong>${ctx.escHtml(t.subject)}</strong> · ${ctx.escHtml(t.status)}
            <p class="muted small">${ctx.escHtml(t.doctor?.doctorName || "No doctor")} · ${ctx.escHtml(t.detail || "")}</p>
            <form data-ticket="${t.id}">
              <select name="status">
                ${["OPEN", "IN_PROGRESS", "RESOLVED"].map((s) => `<option ${s === t.status ? "selected" : ""}>${s}</option>`).join("")}
              </select>
              <input name="note" placeholder="Add a note" />
              <button type="submit">Update</button>
              ${t.doctorId ? `<button type="button" data-company-open="${t.doctorId}">Account</button>` : ""}
            </form>
          </article>`
        )
        .join("") || `<p class="muted">No tickets.</p>`}
    </div>`;
  el.querySelector("#company-ticket-form")?.addEventListener("submit", async (e) => {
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
    await renderTickets(ctx);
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
    el.innerHTML = `<div class="bar"><h2>Billing</h2></div><p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    <div class="bar">
      <h2>Billing</h2>
      <p class="muted small">Confirm payments and renewals. This does not change Super Admin plan editing.</p>
    </div>
    <div class="card list-panel">
      <h3>Subscriptions</h3>
      <table>
        <thead><tr><th>Clinic</th><th>Plan</th><th>Status</th><th>Period end</th><th></th></tr></thead>
        <tbody>
          ${subs
            .map(
              (s) => `<tr>
                <td>${ctx.escHtml(s.clinic?.name || "")}</td>
                <td>${ctx.escHtml(s.plan?.name || "")}</td>
                <td>${ctx.escHtml(s.status)}</td>
                <td>${ctx.escHtml(s.currentPeriodEnd ? String(s.currentPeriodEnd).slice(0, 10) : "")}</td>
                <td>${s.status !== "ACTIVE" ? `<button type="button" data-activate="${s.id}">Confirm payment</button>` : ""}</td>
              </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
    <div class="card list-panel">
      <h3>Payments</h3>
      <table>
        <thead><tr><th>Clinic</th><th>Amount</th><th>Status</th><th>Tran</th></tr></thead>
        <tbody>
          ${payments
            .map(
              (p) => `<tr>
                <td>${ctx.escHtml(p.clinic?.name || "")}</td>
                <td>৳${p.amountBdt}</td>
                <td>${ctx.escHtml(p.status)}</td>
                <td>${ctx.escHtml(p.tranId || "")}</td>
              </tr>`
            )
            .join("") || `<tr><td colspan="4" class="muted">No payments.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  el.querySelectorAll("[data-activate]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!window.confirm("Confirm this payment and activate the subscription?")) return;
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
    el.innerHTML = analyticsHtml(data, ctx.escHtml);
  } catch (err) {
    el.innerHTML = `<div class="bar"><h2>Analytics</h2></div><p class="error">${ctx.escHtml(err.message)}</p>`;
  }
}

async function renderStaff(ctx) {
  const el = document.getElementById("view-company-staff");
  let rows = [];
  try {
    rows = await ctx.api("/company/staff");
  } catch (err) {
    el.innerHTML = `<div class="bar"><h2>Company staff</h2></div><p class="error">${ctx.escHtml(err.message)}</p>`;
    return;
  }
  el.innerHTML = `
    <div class="bar">
      <h2>Company staff</h2>
      <p class="muted small">These roles are company staff, separate from clinic doctor, assistant, and clinic admin.</p>
    </div>
    <form id="company-staff-form" class="card">
      <h3>Add staff</h3>
      <div class="form-grid">
        <label><span>Full name</span><input name="fullName" required /></label>
        <label><span>Email</span><input name="email" type="email" required /></label>
        <label><span>Phone</span><input name="phone" /></label>
        <label><span>Password</span><input name="password" type="password" minlength="6" required /></label>
        <label><span>Role</span>
          <select name="role">
            ${COMPANY_ROLES.map((r) => `<option value="${r}">${r}</option>`).join("")}
          </select>
        </label>
        <label><span>Sales manager</span><input name="companyManager" type="checkbox" /></label>
        <label><span>Referral code</span><input name="referralCode" placeholder="Agent only" /></label>
      </div>
      <button type="submit">Create staff</button>
      <p id="company-staff-msg" class="muted small"></p>
    </form>
    <div class="card list-panel">
      <table>
        <thead><tr><th>Name</th><th>Role</th><th>Login</th><th>Referral</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (u) => `<tr>
                <td>${ctx.escHtml(u.fullName)}</td>
                <td>${ctx.escHtml(u.role)}${u.companyManager ? " · manager" : ""}</td>
                <td>${ctx.escHtml(u.email || u.phone || "")}</td>
                <td>${ctx.escHtml(u.referralCode || "")}</td>
              </tr>`
            )
            .join("") || `<tr><td colspan="4" class="muted">No company staff yet.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  el.querySelector("#company-staff-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = el.querySelector("#company-staff-msg");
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
      await renderStaff(ctx);
    } catch (err) {
      if (msg) msg.textContent = err.message;
    }
  });
}
