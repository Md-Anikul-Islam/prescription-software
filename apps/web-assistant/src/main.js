import { startUpdates } from "../../shared/updates.mjs";
import { applyUiLocale, loadLocale, saveLocale, t } from "./i18n.js";

startUpdates("assistant");
import { mountSectionTips } from "./section-tip.js";
import { enableVoiceFields, teachNameFix } from "./voice-field.js";
import { mountAssistantAccounts } from "./accounts-pos.js";
import { createFilesDialog } from "./attachments.js";
import { connectRealtime, isLive } from "./realtime.js";
import { createSession } from "../../shared/session.mjs";

let uiLocale = loadLocale();

/** Resolve API at call time — Electron injects CLINICAL_OS_API_URL after first paint. */
function apiBase() {
  if (typeof window !== "undefined" && window.CLINICAL_OS_API_URL) {
    return String(window.CLINICAL_OS_API_URL).replace(/\/$/, "");
  }
  // Dev: same-origin Vite proxy (avoids desktop “Failed to fetch” / PNA to :3001).
  if (import.meta.env.DEV) return "/api";
  if (import.meta.env.VITE_API_URL) {
    return String(import.meta.env.VITE_API_URL).replace(/\/$/, "");
  }
  return "http://127.0.0.1:3001";
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const session = createSession({ app: "assistant", tokenKey: "cos.assistant.token", apiBase, onSignedOut: () => showLoggedOut() });
let me = null;
let orgPublic = {
  features: {
    patientRegister: true,
    queue: true,
    dictation: true,
    appointments: true,
    visitFees: true,
    dayClose: true,
    queueScreen: true,
  },
  maintenanceMode: false,
  bannerMessage: "",
};

function applyOrgBanner() {
  const el = document.getElementById("org-banner");
  if (!el) return;
  const text =
    orgPublic.bannerMessage ||
    (orgPublic.maintenanceMode
      ? "Clinic maintenance mode is on — some actions may be locked by Super Admin."
      : "");
  if (!text) {
    el.className = "";
    el.textContent = "";
    return;
  }
  el.textContent = text;
  el.className = `show${orgPublic.maintenanceMode ? " maint" : ""}`;
}

function applyOrgLocks() {
  applyOrgBanner();
  const createBtn = document.querySelector("#create-patient button[type='submit']");
  const addBtn = document.querySelector("#add-form button[type='submit']");
  if (createBtn) {
    createBtn.disabled = orgPublic.features.patientRegister === false;
    createBtn.title =
      orgPublic.features.patientRegister === false
        ? "Patient registration locked by Super Admin"
        : "";
  }
  if (addBtn) {
    addBtn.disabled = orgPublic.features.queue === false;
    addBtn.title =
      orgPublic.features.queue === false
        ? "Queue intake locked by Super Admin"
        : "";
  }
  document.querySelectorAll(".voice-mic").forEach((btn) => {
    if (orgPublic.features.dictation === false) {
      btn.hidden = true;
    }
  });
}

let orgRequest = 0;
let orgApplied = 0;

async function loadOrgPublic() {
  const sequence = ++orgRequest;
  try {
    const signedIn = !!session.token();
    const url = `${apiBase()}/org/public`;
    const options = { signal: AbortSignal.timeout(4000), cache: "no-store" };
    // Signed in: include the clinic's plan, as the doctor panel does.
    const res = await (signedIn ? session.fetch(url, options) : fetch(url, options));
    if (!res.ok) throw new Error("org public failed");
    const body = await res.json();
    if (sequence < orgApplied || signedIn !== !!session.token()) return;
    orgApplied = sequence;
    orgPublic = {
      features: {
        patientRegister: body.features?.patientRegister !== false,
        queue: body.features?.queue !== false,
        dictation: body.features?.dictation !== false,
        appointments: body.features?.appointments !== false,
        visitFees: body.features?.visitFees !== false,
        dayClose: body.features?.dayClose !== false,
        queueScreen: body.features?.queueScreen !== false,
      },
      maintenanceMode: body.maintenanceMode === true,
      bannerMessage: typeof body.bannerMessage === "string" ? body.bannerMessage : "",
    };
    if (body.brand?.color) {
      document.documentElement.style.setProperty("--accent", body.brand.color);
    }
  } catch {
    /* keep defaults */
  }
  applyOrgLocks();
  void accountsPos.refresh();
}

(function syncBadge() {
  const el = document.createElement("div");
  el.id = "sync-badge";
  // pointer-events:none — must not cover Assign serial / queue actions (bottom-right).
  el.style.cssText =
    "position:fixed;bottom:12px;left:12px;background:#fff;border:1px solid #d7e2dd;padding:8px 12px;border-radius:8px;font-size:12px;font-weight:600;z-index:50;pointer-events:none";
  document.body.appendChild(el);
  async function tick() {
    try {
      const h = await fetch(`${apiBase()}/health`, { signal: AbortSignal.timeout(2000) });
      if (!h.ok) throw new Error("down");
      el.textContent = "Online · sync ready";
      el.style.color = "#027a48";
    } catch {
      el.textContent = "Offline · API unreachable";
      el.style.color = "#b42318";
    }
  }
  tick();
  setInterval(tick, 8000);
})();

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  const login = String(path).startsWith("/auth/login");
  const res = await (login ? fetch : session.fetch)(`${apiBase()}${path}`, { ...options, headers, cache: "no-store" });
  if (res.status === 401 && !login) {
    showLoggedOut();
    throw new Error("Session expired — sign in again");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || res.statusText);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Invalid API response for ${path}: ${text.trim().slice(0, 80) || "(empty)"}`);
  }
}

const accountsPos = mountAssistantAccounts({
  api,
  getChamberId: () => document.getElementById("chamber")?.value || "",
  getLocale: () => uiLocale,
  t,
  features: () => orgPublic.features,
});

const files = createFilesDialog({ apiBase, fetch: session.fetch, getUserId: () => me?.id, getLocale: () => uiLocale });

function showLoggedOut() {
  document.querySelector("dialog.pf")?.close();
  me = null;
  session.clear();
  goLive();
  void loadOrgPublic();
  document.getElementById("login").hidden = false;
  document.getElementById("desk").hidden = true;
  const headerUser = document.getElementById("header-user");
  if (headerUser) headerUser.hidden = true;
  const who = document.getElementById("who");
  if (who) who.textContent = "";
}

function logout() {
  session.logout();
  showLoggedOut();
  const err = document.getElementById("login-error");
  if (err) {
    err.hidden = true;
    err.textContent = "";
  }
}

async function boot() {
  if (!session.token()) return;
  try {
    me = await api("/auth/me");
    if (!["ASSISTANT", "ADMIN", "SUPER_ADMIN", "DOCTOR"].includes(me.role)) {
      session.logout();
      throw new Error("Assistant access required");
    }
    document.getElementById("login").hidden = true;
    document.getElementById("desk").hidden = false;
    document.getElementById("who").textContent = `${me.fullName} · ${me.role}`;
    const headerUser = document.getElementById("header-user");
    if (headerUser) headerUser.hidden = false;
    await refreshChambers();
    await loadOrgPublic();
    await refreshQueue();
    goLive();
    await accountsPos.refresh();
    enableVoiceFields(document);
    applyOrgLocks();
    // Prefill seeded Karim for the clinic-day demo loop
    const pq = document.getElementById("pq");
    if (pq?.value) await fillPatients(pq.value).catch(() => {});
  } catch {
    // The server could not be reached: still signed in, so try again.
    if (session.token()) setTimeout(() => void boot(), 5000);
    else showLoggedOut();
  }
}

/** Reload chamber dropdown (new assigns from doctor web/desktop). Keeps current selection when still valid. */
async function refreshChambers() {
  const sel = document.getElementById("chamber");
  if (!sel) return;
  const prev = sel.value;
  const chambers = await api("/chambers");
  const list = Array.isArray(chambers) ? chambers : Array.isArray(chambers?.items) ? chambers.items : [];
  sel.innerHTML = list.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  if (prev && list.some((c) => c.id === prev)) {
    sel.value = prev;
  } else if (list[0]?.id) {
    sel.value = list[0].id;
  }
  if (sel.value !== prev) sel.dispatchEvent(new Event("change"));
}

document.getElementById("logout")?.addEventListener("click", () => logout());

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const err = document.getElementById("login-error");
  err.hidden = true;
  try {
    const data = await api("/auth/login", {
      method: "POST",
      credentials: "include",
      body: JSON.stringify({ email: fd.get("email"), password: fd.get("password"), ...session.loginFields() }),
    });
    await session.save(data);
    await boot();
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  }
});

let stopLive = null;
let liveFor = "";

/** Follows the chosen chamber. Only the queue table and the locks reload, never a form being filled in. */
function goLive() {
  const chamberId = document.getElementById("chamber")?.value || "";
  const want = me && session.token() ? `${me.id}:${chamberId}` : "";
  if (want === liveFor) return;
  liveFor = want;
  stopLive?.();
  stopLive = want
    ? connectRealtime({
        url: `${apiBase()}/events${chamberId ? `?chamberId=${chamberId}` : ""}`,
        fetch: session.fetch,
        onChange: (names) => {
          if (names.has("queue") || names.has("ready")) void refreshQueue().catch(() => {});
          if (names.has("org") || names.has("ready")) void loadOrgPublic();
        },
      })
    : null;
}

let queueAsk = 0;
async function refreshQueue() {
  const chamberId = document.getElementById("chamber").value;
  if (!chamberId) return;
  const ask = ++queueAsk;
  const rows = await api(`/queue?chamberId=${chamberId}`);
  if (ask !== queueAsk) return; // a newer load is on its way
  const currentLabel = t(uiLocale, "btnCurrent");
  const doneLabel = t(uiLocale, "btnDone");
  document.getElementById("queue-body").innerHTML = rows
    .map(
      (r) => `<tr>
      <td>${esc(r.serial)}</td>
      <td>${esc(r.patient.name)}</td>
      <td>${esc(r.patient.phone || "—")}</td>
      <td>${esc(r.feeBdt ?? "—")}</td>
      <td>${esc(r.status)}</td>
      <td>
        <div class="actions">
          <button type="button" class="secondary" data-id="${esc(r.id)}" data-status="current">${esc(currentLabel)}</button>
          <button type="button" class="secondary" data-files="${esc(r.patient.id)}" data-name="${esc(r.patient.name)}">${esc(files.label())}</button>
          ${r.status === "current" ? `<button type="button" data-id="${esc(r.id)}" data-status="done">${esc(doneLabel)}</button>` : ""}
        </div>
      </td>
    </tr>`
    )
    .join("");

  document.querySelectorAll("#queue-body button[data-files]").forEach((btn) => {
    btn.addEventListener("click", () => void files.open({ id: btn.dataset.files, name: btn.dataset.name }));
  });
  document.querySelectorAll("#queue-body button[data-status]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/queue/${btn.dataset.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: btn.dataset.status }),
      });
      await refreshQueue();
      await accountsPos.refresh();
    });
  });
}

document.getElementById("refresh").addEventListener("click", () => {
  void (async () => {
    await refreshChambers().catch(() => {});
    await refreshQueue();
    await accountsPos.refresh();
  })();
});
document.getElementById("chamber").addEventListener("change", () => {
  goLive();
  void refreshQueue().then(() => accountsPos.refresh());
});

// Keep chamber list fresh when doctor assigns/de-assigns (web + Electron).
(function watchChambers() {
  let last = 0;
  const pull = () => {
    if (!session.token() || document.getElementById("desk")?.hidden) return;
    const now = Date.now();
    if (now - last < 2000) return;
    last = now;
    void refreshChambers()
      .then(() => refreshQueue())
      .then(() => accountsPos.refresh())
      .catch(() => {});
  };
  window.addEventListener("focus", pull);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") pull();
  });
  // Every 10 seconds, or every 30 while live updates are connected.
  let ticks = 0;
  window.setInterval(() => {
    if (!isLive() || ++ticks % 3 === 0) pull();
  }, 10000);
})();

const filesBtn = document.getElementById("patient-files");
filesBtn?.addEventListener("click", () => {
  const sel = document.getElementById("patient");
  const option = sel?.selectedOptions?.[0];
  if (!option?.value) return alert(files.chooseText());
  void files.open({ id: option.value, name: option.textContent.split(" · ")[0] });
});

function refreshUiChrome() {
  if (filesBtn) filesBtn.textContent = files.label();
  applyUiLocale(uiLocale);
  mountSectionTips(document, () => uiLocale);
}

document.getElementById("ui-locale")?.addEventListener("change", (e) => {
  uiLocale = saveLocale(e.target.value);
  refreshUiChrome();
  void refreshQueue().catch(() => {});
});

async function fillPatients(q) {
  const query = (q || "").trim();
  if (query.length < 2) return;
  const raw = await api(`/patients?q=${encodeURIComponent(query)}&take=40&page=1`);
  const patients = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
  document.getElementById("patient").innerHTML = patients
    .map((p) => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.phone || "no phone")}</option>`)
    .join("");
}

let searchTimer;
document.getElementById("pq").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    fillPatients(e.target.value).catch(() => {});
  }, 250);
});

document.getElementById("create-patient").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (orgPublic.features.patientRegister === false) {
    document.getElementById("create-msg").textContent =
      "Patient registration is locked by Super Admin";
    return;
  }
  if (orgPublic.features.queue === false) {
    document.getElementById("create-msg").textContent =
      "Queue intake is locked by Super Admin";
    return;
  }
  const fd = new FormData(e.target);
  const msg = document.getElementById("create-msg");
  msg.textContent = "";
  try {
    const ageRaw = fd.get("ageYears");
    const chamberId = document.getElementById("chamber")?.value;
    if (!chamberId) {
      msg.textContent = "Pick a chamber first.";
      return;
    }
    const created = await api("/patients", {
      method: "POST",
      body: JSON.stringify({
        name: fd.get("name"),
        phone: fd.get("phone") || undefined,
        ageYears: ageRaw ? Number(ageRaw) : undefined,
        sex: fd.get("sex") || undefined,
        chamberId,
      }),
    });
    // Instant doctor visibility: create also assigns today’s serial for this chamber.
    const queued = await api("/queue", {
      method: "POST",
      body: JSON.stringify({
        chamberId,
        patientId: created.id,
      }),
    });
    msg.textContent = `Created ${created.name} · serial #${queued.serial} — on doctor queue now.`;
    document.getElementById("pq").value = created.name;
    await fillPatients(created.name);
    e.target.reset();
    await refreshQueue();
    await accountsPos.refresh();
  } catch (ex) {
    msg.textContent = ex.message;
  }
});

document.getElementById("add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (orgPublic.features.queue === false) {
    return alert("Queue intake is locked by Super Admin");
  }
  const fd = new FormData(e.target);
  const patientId = document.getElementById("patient").value;
  const chamberId = document.getElementById("chamber").value;
  if (!patientId) return alert("Select a patient");
  try {
    await api("/queue", {
      method: "POST",
      body: JSON.stringify({
        chamberId,
        patientId,
        feeBdt: (() => {
          const raw = String(fd.get("feeBdt") ?? "").trim();
          if (raw === "") return undefined;
          const n = Number(raw);
          return Number.isFinite(n) ? n : undefined;
        })(),
        vitalsJson: {
          bp: fd.get("bp") || undefined,
          pulse: fd.get("pulse") || undefined,
        },
      }),
    });
    e.target.reset();
    await refreshQueue();
    await accountsPos.refresh();
  } catch (ex) {
    alert(ex instanceof Error ? ex.message : "Could not add to queue");
  }
});

document.getElementById("save-name-spelling")?.addEventListener("click", () => {
  const nameEl = document.querySelector('#create-patient input[name="name"]');
  const msg = document.getElementById("create-msg");
  const heard = String(nameEl?.dataset?.voiceLastHeard || "").trim();
  const wanted = String(nameEl?.value || "").trim();
  if (!heard) {
    if (msg) msg.textContent = "Use Mic on Name first, then edit if needed, then Save spelling.";
    return;
  }
  if (!wanted) {
    if (msg) msg.textContent = "Type the correct name in the Name field.";
    return;
  }
  if (heard.toLowerCase() === wanted.toLowerCase()) {
    if (msg) msg.textContent = "Name already matches what the mic wrote — nothing to teach.";
    return;
  }
  teachNameFix(heard, wanted);
  // Also teach word-by-word when lengths match (e.g. Murshid Hossain → Morshed Hossain)
  const hw = heard.split(/\s+/);
  const ww = wanted.split(/\s+/);
  if (hw.length === ww.length) {
    for (let i = 0; i < hw.length; i++) {
      if (hw[i].toLowerCase() !== ww[i].toLowerCase()) teachNameFix(hw[i], ww[i]);
    }
  }
  if (msg) msg.textContent = `Spelling saved: “${heard}” → “${wanted}”. Next Mic on this PC will prefer that.`;
});

// Backup when a live signal is missed or the assistant is not connected.
window.addEventListener("cos:content-changed", () => void loadOrgPublic());
window.addEventListener("focus", () => void loadOrgPublic());
window.addEventListener("online", () => void loadOrgPublic());
window.setInterval(() => {
  if (document.visibilityState !== "hidden" && !isLive()) void loadOrgPublic();
}, 15_000);

refreshUiChrome();
void loadOrgPublic().then(() => boot());
