/** Read at call time — Electron injects CLINICAL_OS_API_URL after first paint. */
function apiBase() {
  if (typeof window !== "undefined" && window.CLINICAL_OS_API_URL) {
    return String(window.CLINICAL_OS_API_URL).replace(/\/$/, "");
  }
  if (import.meta.env.VITE_API_URL) {
    return String(import.meta.env.VITE_API_URL).replace(/\/$/, "");
  }
  if (typeof location !== "undefined" && /:(5180)\b/.test(location.origin)) {
    return `${location.origin}/api`;
  }
  return "http://127.0.0.1:3001";
}

const FEATURE_LABELS = {
  helper: "Clinical Helper",
  helperDiagnose: "Diagnose assist",
  library: "Doctor library",
  dictation: "Mic / dictation",
  anatomy3d: "Anatomy 3D",
  medicineSearch: "Medicine search",
  prescriptionSign: "Rx sign",
  patientRegister: "Patient register",
  queue: "Queue",
  share: "Share Rx",
  print: "Print",
  syncPush: "Cloud sync push",
};

function setMsg(el, text, kind) {
  if (!el) return;
  el.textContent = text || "";
  el.className = `form-msg${kind ? ` ${kind}` : ""}`;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeHttpUrl(raw) {
  try {
    const u = new URL(String(raw || ""));
    if (u.protocol === "http:" || u.protocol === "https:") return u.href;
  } catch {
    /* ignore */
  }
  return "";
}

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  const res = await fetch(`${apiBase()}${path}`, { ...options, headers, cache: "no-store" });
  const text = await res.text();
  let body = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      if (!res.ok) throw new Error(res.statusText || "Request failed");
      throw new Error(`Invalid API response for ${path}: ${text.trim().slice(0, 80)}`);
    }
  }
  if (!res.ok) {
    const msg =
      (typeof body.message === "string" && body.message) ||
      (Array.isArray(body.message) && body.message.join(", ")) ||
      res.statusText ||
      "Request failed";
    throw new Error(msg);
  }
  return body;
}

function featureList(features) {
  return Object.keys(FEATURE_LABELS)
    .map((k) => {
      const on = features?.[k] === true;
      return `<li class="${on ? "on" : "off"}">${on ? "✓" : "–"} ${FEATURE_LABELS[k]}</li>`;
    })
    .join("");
}

async function loadRelease() {
  const btn = document.getElementById("download-btn");
  const meta = document.getElementById("download-meta");
  try {
    const rel = await api("/releases/latest?platform=win");
    const url = safeHttpUrl(rel.downloadUrl);
    if (!rel.available || !url) {
      btn.setAttribute("aria-disabled", "true");
      btn.removeAttribute("href");
      meta.textContent = rel.message || "Installer not published yet";
      return;
    }
    btn.href = url;
    btn.setAttribute("aria-disabled", "false");
    btn.download = rel.fileName || "";
    meta.textContent = `v${rel.version}${rel.fileName ? ` · ${rel.fileName}` : ""}`;
  } catch (err) {
    btn.setAttribute("aria-disabled", "true");
    btn.removeAttribute("href");
    meta.textContent = `Could not load installer (${err.message})`;
  }
}

async function loadPlans() {
  const grid = document.getElementById("plans-grid");
  const select = document.getElementById("plan-select");
  select.disabled = true;
  select.innerHTML = `<option value="">Loading plans…</option>`;
  try {
    const plans = await api("/billing/plans");
    if (!plans.length) {
      grid.innerHTML = `<p class="muted">No active plans yet — Super Admin will publish pricing soon.</p>`;
      select.innerHTML = `<option value="">No plans available</option>`;
      return;
    }
    grid.innerHTML = plans
      .map(
        (p) => `
      <article class="plan-card">
        <h3>${escapeHtml(p.name)}${p.nameBn ? ` · ${escapeHtml(p.nameBn)}` : ""}</h3>
        <div class="plan-price">৳${Number(p.priceBdt).toLocaleString("en-BD")}
          <span>/ ${p.intervalMonths || 1} mo</span>
        </div>
        <ul class="plan-feats">${featureList(p.features)}</ul>
      </article>`
      )
      .join("");
    select.innerHTML = plans
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} — ৳${p.priceBdt}/${p.intervalMonths || 1} mo</option>`
      )
      .join("");
    select.disabled = false;
  } catch (err) {
    grid.innerHTML = `<p class="form-msg err">Failed to load plans: ${escapeHtml(err.message)}</p>`;
    select.innerHTML = `<option value="">Plans unavailable — retry later</option>`;
  }
}

function toggleBmdc() {
  const role = document.querySelector('#register-clinic [name="ownerRole"]')?.value;
  const field = document.getElementById("bmdc-field");
  const input = field?.querySelector("input");
  const isDoctor = role === "DOCTOR";
  if (field) field.hidden = !isDoctor;
  if (input) {
    input.required = isDoctor;
    input.disabled = !isDoctor;
    if (!isDoctor) input.value = "";
  }
}

function toggleStaffBmdc() {
  const role = document.querySelector('#register-staff [name="role"]')?.value;
  const field = document.getElementById("staff-bmdc-field");
  const input = field?.querySelector("input");
  const isDoctor = role === "DOCTOR";
  if (field) field.hidden = !isDoctor;
  if (input) {
    input.required = isDoctor;
    input.disabled = !isDoctor;
    if (!isDoctor) input.value = "";
  }
}

document.querySelector('#register-clinic [name="ownerRole"]')?.addEventListener("change", toggleBmdc);
document.querySelector('#register-staff [name="role"]')?.addEventListener("change", toggleStaffBmdc);
toggleBmdc();
toggleStaffBmdc();

document.getElementById("register-clinic")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById("register-msg");
  const fd = new FormData(form);
  const planId = String(fd.get("planId") || "").trim();
  if (!planId) {
    setMsg(msg, "Select a plan (wait for catalog to load if needed).", "err");
    return;
  }
  const payload = {
    clinicName: String(fd.get("clinicName") || "").trim(),
    clinicPhone: String(fd.get("clinicPhone") || "").trim() || undefined,
    clinicAddress: String(fd.get("clinicAddress") || "").trim() || undefined,
    ownerFullName: String(fd.get("ownerFullName") || "").trim(),
    ownerPhone: String(fd.get("ownerPhone") || "").trim(),
    ownerEmail: String(fd.get("ownerEmail") || "").trim() || undefined,
    password: String(fd.get("password") || ""),
    ownerRole: String(fd.get("ownerRole") || "DOCTOR"),
    bmdc: String(fd.get("bmdc") || "").trim() || undefined,
    planId,
    paymentNote: String(fd.get("paymentNote") || "").trim() || undefined,
  };
  setMsg(msg, "Submitting…");
  try {
    const res = await api("/auth/register-clinic", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setMsg(
      msg,
      `${res.message} Invite code: ${res.clinic?.inviteCode}. Plan: ${res.subscription?.plan?.name} (৳${res.subscription?.plan?.priceBdt}). Doctor login: phone + BMDC on the doctor app (OTP or the password you set).`,
      "ok"
    );
    form.reset();
    toggleBmdc();
    await loadPlans();
  } catch (err) {
    setMsg(msg, err.message, "err");
  }
});

document.getElementById("register-staff")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById("join-msg");
  const fd = new FormData(form);
  const payload = {
    inviteCode: String(fd.get("inviteCode") || "").trim().toUpperCase(),
    role: String(fd.get("role") || "DOCTOR"),
    fullName: String(fd.get("fullName") || "").trim(),
    phone: String(fd.get("phone") || "").trim(),
    email: String(fd.get("email") || "").trim() || undefined,
    password: String(fd.get("password") || ""),
    bmdc: String(fd.get("bmdc") || "").trim() || undefined,
  };
  setMsg(msg, "Submitting…");
  try {
    const res = await api("/auth/register-staff", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setMsg(
      msg,
      res.message ||
        `Joined ${res.clinic?.name || "clinic"} as ${res.user?.role || payload.role}. You can sign in on desktop.`,
      "ok"
    );
    form.reset();
    toggleStaffBmdc();
  } catch (err) {
    setMsg(msg, err.message, "err");
  }
});

void loadRelease();
void loadPlans();
