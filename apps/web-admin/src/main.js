import { startUpdates } from "../../shared/updates.mjs";
import { controlsCopy, getAdminLang, setAdminLang } from "./controls-i18n.js";

startUpdates("admin");
import { openChamberPrint } from "./chamber-print.js";
import { renderPresets } from "./presets.js";
import { createSession } from "../../shared/session.mjs";

/** Read at call time — Electron injects CLINICAL_OS_API_URL after first paint. */
function apiBase() {
  if (typeof window !== "undefined" && window.CLINICAL_OS_API_URL) {
    return String(window.CLINICAL_OS_API_URL).replace(/\/$/, "");
  }
  return String(import.meta.env.VITE_API_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
}

/** Dec 31 client package — hide subscriptions / Super Controls chrome. */
const CLIENT_PACKAGE =
  String(import.meta.env.VITE_CLIENT_PACKAGE || "").toLowerCase() === "1" ||
  String(import.meta.env.VITE_CLIENT_PACKAGE || "").toLowerCase() === "true" ||
  (typeof location !== "undefined" && /client\.html$/i.test(location.pathname));

/** Build stamp — when this changes after a deploy, force one hard reload so browsers drop stale JS/CSS. */
const APP_BUILD = String(import.meta.env.VITE_APP_BUILD || "dev");
const BUILD_KEY = "cos.admin.build";
(function bustStaleAdminBuild() {
  try {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((r) => void r.unregister());
      });
    }
    const prev = localStorage.getItem(BUILD_KEY);
    if (prev && prev !== APP_BUILD) {
      localStorage.setItem(BUILD_KEY, APP_BUILD);
      // file:// / Electron: location.replace aborts loadFile (ERR_ABORTED). Fresh dist is enough.
      const isFileOrElectron =
        location.protocol === "file:" ||
        !!(window.clinicalOSDesktop || /Electron/i.test(navigator.userAgent || ""));
      if (!isFileOrElectron) {
        const url = new URL(location.href);
        url.searchParams.set("_v", APP_BUILD);
        location.replace(url.toString());
        return;
      }
    }
    localStorage.setItem(BUILD_KEY, APP_BUILD);
  } catch {
    /* ignore */
  }
})();

const session = createSession({ app: "admin", tokenKey: "cos.admin.token", apiBase, onSignedOut: () => signedOut() });

const state = {
  user: null,
  lang: getAdminLang(),
};

/** Patient messaging status in plain language (never show dry-run / .env / console). */
function plainMessagingStatus(notify) {
  if (!notify) return "";
  if (notify.mode === "live") {
    return "Patient text messages and WhatsApp are turned on and sending for real.";
  }
  return "Patient text messages and WhatsApp are in practice mode — nothing is sent to real phones yet. They will go live when messaging is switched on for the clinic.";
}

/** Dashboard clinic-status copy: English + Bangla, with the prevalent English term kept. */
function clinicStatusRows(ops) {
  if (!ops) {
    return [
      {
        k: "Status",
        en: "Clinic status is loading…",
        bn: "Clinic status লোড হচ্ছে…",
      },
    ];
  }
  const otpLive = ops.auth?.otpMode === "live";
  const bmdcLive = ops.auth?.bmdcVerifyMode === "external";
  const msgLive = ops.notify?.mode === "live";
  return [
    {
      k: "Login codes · লগইন কোড",
      en: otpLive
        ? "Login OTP is live: a real SMS/email code is sent to the staff phone or inbox."
        : "Practice mode: real SMS is not sent. Demo / practice login codes work so the clinic can test sign-in.",
      bn: otpLive
        ? "Login code এখন live — আসল OTP পাঠানো হয়।"
        : "Practice mode: আসল SMS যায় না। Testing-এর জন্য demo code দিয়ে login করা যায়।",
    },
    {
      k: "Doctor license · BMDC",
      en: bmdcLive
        ? "Doctor BMDC numbers are checked against the live medical register."
        : "Format rules only: the BMDC number must look valid. The live BMDC register is not queried yet.",
      bn: bmdcLive
        ? "BMDC নম্বর live register থেকে যাচাই হয়।"
        : "শুধু format check — নম্বর দেখতে ঠিক কিনা দেখা হয়। Live BMDC register এখনো কল হয় না।",
    },
    {
      k: "Patient messages · রোগীর মেসেজ",
      en: msgLive
        ? "Patient SMS and WhatsApp are live and go to real phones."
        : "Practice mode: patient SMS / WhatsApp are not sent to real phones yet.",
      bn: msgLive
        ? "Patient message এখন live — আসল ফোনে যায়।"
        : "Practice mode: রোগীর ফোনে এখনো আসল SMS / WhatsApp যায় না।",
    },
  ];
}

const dashboardUi = { rxDays: 1 };

const DASH_RX_RANGES = [
  { days: 1, label: "Today · আজ" },
  { days: 3, label: "Last 3 days · ৩ দিন" },
  { days: 7, label: "Last 7 days · ৭ দিন" },
  { days: 15, label: "Last 15 days · ১৫ দিন" },
  { days: 30, label: "Last 1 month · ১ মাস" },
];

function syncLangSwitch() {
  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lang === state.lang);
  });
  document.documentElement.lang = state.lang === "bn" ? "bn" : "en";
}

document.querySelectorAll(".lang-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.lang = setAdminLang(btn.dataset.lang);
    syncLangSwitch();
    const controlsView = document.getElementById("view-controls");
    if (controlsView && !controlsView.hidden && state.user?.role === "SUPER_ADMIN") {
      void renderControls();
    }
  });
});
syncLangSwitch();

async function refreshSyncBadge() {
  let el = document.getElementById("sync-badge");
  if (!el) {
    el = document.createElement("div");
    el.id = "sync-badge";
    el.style.cssText =
      "position:fixed;bottom:12px;left:12px;background:#fff;border:1px solid #d7e2dd;padding:8px 12px;border-radius:8px;font-size:12px;font-weight:600;z-index:50;box-shadow:0 4px 14px rgba(0,0,0,.08);pointer-events:none";
    document.body.appendChild(el);
  }
  try {
    const h = await fetch(`${apiBase()}/health`, { signal: AbortSignal.timeout(2000) });
    if (!h.ok) throw new Error("down");
    const s = await fetch(`${apiBase()}/sync/status`).then((r) => r.json());
    el.textContent = s.ready ? "Online · sync ready" : "Online · sync degraded";
    el.style.color = "#027a48";
  } catch {
    el.textContent = "Offline · API unreachable (sync paused)";
    el.style.color = "#b42318";
  }
}
refreshSyncBadge();
setInterval(refreshSyncBadge, 8000);

function signedOut() {
  session.clear();
  state.user = null;
  resetAdminViews();
  showApp(false);
}

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  const login = String(path).startsWith("/auth/login");
  const res = await (login ? fetch : session.fetch)(`${apiBase()}${path}`, { ...options, headers, cache: "no-store" });
  if (res.status === 401 && !login) {
    signedOut();
    throw new Error("Session expired — sign in again");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    const msg =
      (typeof err.message === "string" && err.message) ||
      (Array.isArray(err.message) && err.message.join(", ")) ||
      JSON.stringify(err);
    throw new Error(msg);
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

/** Multipart upload — do not set Content-Type (browser sets boundary). */
async function apiUpload(path, formData) {
  const res = await session.fetch(`${apiBase()}${path}`, { method: "POST", body: formData });
  if (res.status === 401) {
    signedOut();
    throw new Error("Session expired — sign in again");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    const msg =
      (typeof err.message === "string" && err.message) ||
      (Array.isArray(err.message) && err.message.join(", ")) ||
      JSON.stringify(err);
    throw new Error(msg);
  }
  return res.json();
}

function sponsorImageSrc(path) {
  const p = String(path || "").trim();
  if (!p) return "";
  if (/^https?:\/\//i.test(p) || p.startsWith("data:")) return p;
  if (p.startsWith("/")) return `${apiBase()}${p}`;
  return p;
}

const SPONSOR_IMAGE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,image/svg+xml";
const SPONSOR_IMAGE_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".svg",
]);

function spotlightImageFieldHtml(controlsCopy, imageUrl) {
  const src = sponsorImageSrc(imageUrl);
  const browseLabel =
    controlsCopy.imageBrowseFolder || "Browse folder (thumbnails)";
  const emptyLabel =
    controlsCopy.imageEmpty || "No image uploaded yet — pick a file or browse a folder.";
  // Only render <img> when we have a real URL; broken/stale paths show empty copy (no browser icon).
  const previewInner = src
    ? `<img src="${escHtml(src)}" alt="" data-spotlight-img onerror="const p=this.closest('[data-spotlight-preview]');this.remove();if(p){p.classList.add('is-empty');const s=p.querySelector('[data-spotlight-empty]');if(s)s.hidden=false;}" />
       <span class="muted small" data-spotlight-empty hidden>${escHtml(emptyLabel)}</span>`
    : `<span class="muted small" data-spotlight-empty>${escHtml(emptyLabel)}</span>`;
  return `<div class="field spotlight-image-field">
    <span class="field-label">${escHtml(controlsCopy.imageUpload || "Spotlight image")}</span>
    <div class="spotlight-file-actions">
      <input type="file" name="sponsorImageFile" accept="${SPONSOR_IMAGE_ACCEPT}" />
      <button type="button" class="ghost" data-spotlight-browse-folder>${escHtml(browseLabel)}</button>
    </div>
    <p class="muted small">${escHtml(
      controlsCopy.imageUploadHint ||
        "Pick a file, or Browse folder to see thumbnails (e.g. Downloads). Original quality — no URL."
    )}</p>
    <div class="spotlight-preview${src ? "" : " is-empty"}" data-spotlight-preview>
      ${previewInner}
    </div>
    ${
      src
        ? `<button type="button" class="ghost small" data-spotlight-clear>${escHtml(
            controlsCopy.imageClear || "Remove image"
          )}</button>`
        : ""
    }
  </div>`;
}

function assignFileToInput(input, file) {
  if (!input || !file) return false;
  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

function setSpotlightPreview(root, file) {
  const preview = root?.querySelector?.("[data-spotlight-preview]");
  if (!preview || !file) return;
  const url = URL.createObjectURL(file);
  preview.classList.remove("is-empty");
  preview.innerHTML = `<img src="${url}" alt="" data-spotlight-img />
    <span class="spotlight-preview-name muted small">${escHtml(file.name)}</span>`;
}

async function collectImageFilesFromDirectory(dirHandle) {
  const out = [];
  for await (const entry of dirHandle.values()) {
    if (entry.kind !== "file") continue;
    const name = String(entry.name || "");
    const lower = name.toLowerCase();
    const dot = lower.lastIndexOf(".");
    const ext = dot >= 0 ? lower.slice(dot) : "";
    if (!SPONSOR_IMAGE_EXTS.has(ext)) continue;
    try {
      const file = await entry.getFile();
      if (file?.type && !String(file.type).startsWith("image/") && ext !== ".svg") {
        continue;
      }
      out.push(file);
    } catch {
      /* skip unreadable */
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return out;
}

/** Folder thumbnail grid — Windows file dialogs often hide Downloads thumbs. */
async function openSpotlightFolderPicker(fileInput, copy) {
  if (!window.showDirectoryPicker) {
    throw new Error(
      copy.imageBrowseUnsupported ||
        "This browser cannot open a folder picker. Use the file chooser, or open Admin in Chrome/Edge."
    );
  }
  const dirHandle = await window.showDirectoryPicker({ mode: "read" });
  const files = await collectImageFilesFromDirectory(dirHandle);
  if (!files.length) {
    throw new Error(copy.imageBrowseEmpty || "No image files found in that folder.");
  }

  return new Promise((resolve) => {
    document.getElementById("spotlight-folder-modal")?.remove();

    const modal = document.createElement("div");
    modal.id = "spotlight-folder-modal";
    modal.className = "spotlight-folder-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = `
      <div class="spotlight-folder-sheet">
        <header class="spotlight-folder-head">
          <div>
            <h3>${escHtml(copy.imageBrowseTitle || "Pick spotlight image")}</h3>
            <p class="muted small">${escHtml(
              (copy.imageBrowseCount || "{n} images — click a thumbnail to select").replace(
                "{n}",
                String(files.length)
              )
            )}</p>
          </div>
          <button type="button" class="ghost" data-folder-close>${escHtml(
            copy.imageBrowseClose || "Close"
          )}</button>
        </header>
        <div class="spotlight-folder-grid" data-folder-grid></div>
      </div>`;

    const grid = modal.querySelector("[data-folder-grid]");
    const objectUrls = [];
    for (const file of files) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "spotlight-thumb-card";
      const url = URL.createObjectURL(file);
      objectUrls.push(url);
      btn.innerHTML = `<img src="${url}" alt="" loading="lazy" /><span title="${escHtml(
        file.name
      )}">${escHtml(file.name)}</span>`;
      btn.addEventListener("click", () => {
        assignFileToInput(fileInput, file);
        cleanup();
        resolve(file);
      });
      grid.appendChild(btn);
    }

    function cleanup() {
      objectUrls.forEach((u) => URL.revokeObjectURL(u));
      modal.remove();
      document.removeEventListener("keydown", onKey);
    }
    function onKey(e) {
      if (e.key === "Escape") {
        cleanup();
        resolve(null);
      }
    }
    modal.querySelector("[data-folder-close]")?.addEventListener("click", () => {
      cleanup();
      resolve(null);
    });
    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        cleanup();
        resolve(null);
      }
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(modal);
  });
}

function wireSpotlightImageField(root, copy) {
  if (!root) return;
  const fileInput = root.querySelector('input[name="sponsorImageFile"]');
  const browseBtn = root.querySelector("[data-spotlight-browse-folder]");
  const clearBtn = root.querySelector("[data-spotlight-clear]");
  if (!fileInput) return;

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) setSpotlightPreview(root, file);
  });

  browseBtn?.addEventListener("click", async () => {
    const form = root.closest("form") || root;
    const msg =
      form.querySelector("#pharma-spotlight-msg") ||
      form.querySelector("#controls-msg");
    try {
      if (msg) msg.textContent = "";
      await openSpotlightFolderPicker(fileInput, copy || {});
    } catch (err) {
      if (err?.name === "AbortError") return;
      const text = err.message || "Could not open folder";
      if (msg) msg.textContent = text;
      else window.alert(text);
    }
  });

  clearBtn?.addEventListener("click", async () => {
    const form = root.closest("form") || root;
    const msg =
      form.querySelector("#pharma-spotlight-msg") ||
      form.querySelector("#controls-msg");
    try {
      await api("/org/controls/sponsor-image", { method: "DELETE" });
      if (msg) msg.textContent = copy?.imageCleared || "Spotlight image removed.";
      const preview = root.querySelector("[data-spotlight-preview]");
      if (preview) {
        preview.classList.add("is-empty");
        preview.innerHTML = `<span class="muted small" data-spotlight-empty>${escHtml(
          copy?.imageEmpty || "No image uploaded yet — pick a file or browse a folder."
        )}</span>`;
      }
      clearBtn.remove();
      if (fileInput) fileInput.value = "";
    } catch (err) {
      const text = err.message || "Could not remove image";
      if (msg) msg.textContent = text;
      else window.alert(text);
    }
  });
}

function showApp(show) {
  document.getElementById("login-view").hidden = show;
  document.getElementById("app-view").hidden = !show;
}

function resetAdminViews() {
  document.querySelectorAll("aside .nav").forEach((b) => b.classList.remove("active"));
  const dashNav = document.querySelector('aside .nav[data-view="dashboard"]');
  if (dashNav) dashNav.classList.add("active");
  document.querySelectorAll("main .view").forEach((v) => {
    v.hidden = true;
    if (v.id !== "view-dashboard") v.innerHTML = "";
  });
  const dash = document.getElementById("view-dashboard");
  if (dash) dash.hidden = false;
}

async function bootSession() {
  if (!session.token()) return showApp(false);
  try {
    state.user = await api("/auth/me");
    if (!["SUPER_ADMIN", "ADMIN"].includes(state.user.role)) {
      session.logout();
      throw new Error("Admin role required");
    }
    document.getElementById("whoami").textContent = `${state.user.fullName} · ${state.user.role}`;
    document.querySelectorAll(
      'aside .nav[data-view="controls"], aside .nav[data-view="plans"], aside .nav[data-view="subscriptions"], aside .nav[data-view="releases"]'
    ).forEach((btn) => {
      if (CLIENT_PACKAGE || btn.classList.contains("nav-deferred")) {
        btn.hidden = true;
        return;
      }
      btn.hidden = state.user.role !== "SUPER_ADMIN";
    });
    const pharmaNav = document.querySelector('aside .nav[data-view="pharma"]');
    if (pharmaNav && !CLIENT_PACKAGE && !pharmaNav.classList.contains("nav-deferred")) {
      pharmaNav.hidden = state.user.role !== "SUPER_ADMIN";
    }
    if (CLIENT_PACKAGE) {
      document.querySelectorAll("aside .nav.nav-deferred").forEach((btn) => {
        btn.hidden = true;
      });
    }
    resetAdminViews();
    showApp(true);
    try {
      await renderDashboard();
    } catch (dashErr) {
      console.error(dashErr);
      const el = document.getElementById("view-dashboard");
      if (el) {
        el.innerHTML = `<div class="bar"><h2>Dashboard</h2></div>
          <p class="error">Signed in, but dashboard failed to load: ${dashErr.message || dashErr}</p>`;
      }
    }
  } catch (err) {
    // The server could not be reached: still signed in, so try again.
    if (session.token()) setTimeout(() => void bootSession(), 5000);
    else signedOut();
    const errEl = document.getElementById("login-error");
    if (errEl && err.message) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  }
}

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const errEl = document.getElementById("login-error");
  errEl.hidden = true;
  try {
    const data = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: fd.get("email"),
        password: fd.get("password"),
        ...session.loginFields(),
      }),
      credentials: "include",
    });
    await session.save(data);
    await bootSession();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
});

document.getElementById("logout").addEventListener("click", () => {
  session.logout();
  signedOut();
});

document.querySelectorAll("aside .nav").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const view = btn.dataset.view;
    const superOnly = ["controls", "plans", "subscriptions", "releases"];
    if (superOnly.includes(view) && state.user?.role !== "SUPER_ADMIN") {
      return;
    }
    document.querySelectorAll("aside .nav").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll("main .view").forEach((v) => (v.hidden = true));
    document.getElementById(`view-${view}`).hidden = false;
    if (view === "dashboard") await renderDashboard();
    if (view === "pharma") await renderPharmaBind();
    if (view === "controls") await renderControls();
    if (view === "plans") await renderPlans();
    if (view === "subscriptions") await renderSubscriptions();
    if (view === "releases") await renderReleases();
    if (view === "users") await renderUsers();
    if (view === "chambers") await renderChambers();
    if (view === "medicines") await renderMedicines();
    if (view === "presets")
      await renderPresets({ api, escHtml, asPage, pagerHtml, isSuper: state.user?.role === "SUPER_ADMIN" });
    if (view === "otp") await renderOtpLogs();
    if (view === "library") await renderLibrary();
    if (view === "sync") await renderSyncConflicts();
    if (view === "audit") await renderAudit();
  });
});

// Keep the open admin view current without overwriting unsaved edits.
(function watchAdminChanges() {
  const relevant = new Set(["dashboard", "pharma", "controls", "plans", "subscriptions", "medicines", "presets", "chambers"]);
  const dirty = new Set();
  const currentView = () => document.querySelector("aside .nav.active")?.dataset.view || "";
  const removeNotice = () => document.getElementById("cos-admin-data-notice")?.remove();

  document.querySelector("main")?.addEventListener("input", () => dirty.add(currentView()));
  document.querySelector("main")?.addEventListener("change", () => dirty.add(currentView()));
  document.querySelectorAll("aside .nav").forEach((btn) => {
    btn.addEventListener("click", () => {
      dirty.delete(btn.dataset.view);
      removeNotice();
    }, true);
  });

  window.addEventListener("cos:content-changed", () => {
    if (!state.user || document.getElementById("app-view")?.hidden) return;
    const view = currentView();
    if (!relevant.has(view)) return;
    const root = document.getElementById(`view-${view}`);
    const active = document.activeElement;
    const editing =
      root &&
      active &&
      root.contains(active) &&
      (active.matches("input, textarea, select") || active.isContentEditable);
    const nav = document.querySelector(`aside .nav[data-view="${view}"]`);
    if (!nav) return;
    if (!dirty.has(view) && !editing) {
      nav.click();
      return;
    }
    if (document.getElementById("cos-admin-data-notice")) return;
    const notice = document.createElement("div");
    notice.id = "cos-admin-data-notice";
    notice.setAttribute("role", "status");
    notice.style.cssText =
      "position:fixed;left:16px;bottom:16px;z-index:10000;display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:8px;background:#fff;color:#123c32;border:1px solid #b7d5cb;box-shadow:0 6px 20px rgba(0,0,0,.15);font:14px system-ui,sans-serif";
    const text = document.createElement("span");
    text.textContent = "Data changed on the server.";
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.textContent = "Refresh view";
    refresh.addEventListener("click", () => {
      const current = document.querySelector("aside .nav.active");
      removeNotice();
      current?.click();
    });
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = "Dismiss";
    dismiss.addEventListener("click", removeNotice);
    notice.append(text, refresh, dismiss);
    document.body.appendChild(notice);
  });
})();

const PLAN_FEATURE_KEYS = [
  "helper",
  "helperDiagnose",
  "library",
  "dictation",
  "anatomy3d",
  "medicineSearch",
  "prescriptionSign",
  "patientRegister",
  "queue",
  "share",
  "print",
  "syncPush",
];

const PLAN_FEATURE_LABELS = {
  helper: "Helper",
  helperDiagnose: "Diagnose",
  library: "Library",
  dictation: "Mic / dictation",
  anatomy3d: "Anatomy 3D",
  medicineSearch: "Medicine search",
  prescriptionSign: "Rx sign",
  patientRegister: "Patient register",
  queue: "Queue",
  share: "Share",
  print: "Print",
  syncPush: "Sync push",
};

function featureChecks(prefix, features = {}) {
  return `<div class="feat-grid" data-features="${prefix}">
    ${PLAN_FEATURE_KEYS.map(
      (k) => `<label class="feat-check"><input type="checkbox" data-feat="${k}" ${
        features[k] !== false ? "checked" : ""
      }/> <span>${PLAN_FEATURE_LABELS[k] || k}</span></label>`
    ).join("")}
  </div>`;
}

function readFeatures(root) {
  const out = {};
  for (const k of PLAN_FEATURE_KEYS) {
    const input = root.querySelector(`input[data-feat="${k}"]`);
    out[k] = !!(input && input.checked);
  }
  return out;
}

function statusPill(status) {
  const s = String(status || "").toUpperCase();
  const cls =
    s === "ACTIVE" || s === "PAID"
      ? "ok"
      : s === "PENDING" || s === "REVIEW" || s === "INITIATED"
        ? "warn"
        : s === "CANCELLED" || s === "PAST_DUE" || s === "FAILED" || s === "EXPIRED"
          ? "bad"
          : "";
  return `<span class="pill ${cls}">${escapeHtml(s || "—")}</span>`;
}

function closeAdminModal() {
  document.getElementById("admin-modal")?.remove();
  document.removeEventListener("keydown", adminModalOnKey);
}

function adminModalOnKey(e) {
  if (e.key === "Escape") closeAdminModal();
}

function openAdminModal({ title, subtitle = "", bodyHtml, wide = false }) {
  closeAdminModal();
  const modal = document.createElement("div");
  modal.id = "admin-modal";
  modal.className = "admin-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "admin-modal-title");
  modal.innerHTML = `
    <div class="admin-modal-sheet${wide ? " is-wide" : ""}">
      <header class="admin-modal-head">
        <div>
          <h3 id="admin-modal-title">${escapeHtml(title)}</h3>
          ${subtitle ? `<p class="muted small">${escapeHtml(subtitle)}</p>` : ""}
        </div>
        <button type="button" class="ghost" data-admin-modal-close>Close</button>
      </header>
      <div class="admin-modal-body">${bodyHtml}</div>
    </div>`;
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest("[data-admin-modal-close]")) closeAdminModal();
  });
  document.addEventListener("keydown", adminModalOnKey);
  document.body.appendChild(modal);
  modal.querySelector("input, select, textarea, button")?.focus?.();
  return modal;
}

function planSeatText(n) {
  return n == null || n === "" ? "Unlimited" : String(n);
}

function planFeatureCount(features = {}) {
  return PLAN_FEATURE_KEYS.filter((k) => features[k] !== false).length;
}

function planFormHtml(plan) {
  const editing = !!plan;
  const p = plan || {};
  return `
    <div class="form-grid form-grid-4">
      <label><span>Name</span><input name="name" required value="${escapeAttr(p.name || "")}" placeholder="Pro" /></label>
      <label><span>Name (BN)</span><input name="nameBn" value="${escapeAttr(p.nameBn || "")}" placeholder="প্রো" /></label>
      <label><span>Price (BDT)</span><input name="priceBdt" type="number" min="10" value="${p.priceBdt ?? 1990}" required /></label>
      <label><span>Interval (months)</span><input name="intervalMonths" type="number" min="1" value="${p.intervalMonths || 1}" /></label>
      <label><span>Max doctors</span><input name="maxDoctors" type="number" min="1" value="${p.maxDoctors ?? ""}" placeholder="Unlimited" /></label>
      <label><span>Max assistants</span><input name="maxAssistants" type="number" min="1" value="${p.maxAssistants ?? ""}" placeholder="Unlimited" /></label>
      <label><span>Badge</span><input name="badge" value="${escapeAttr(p.badge || "")}" placeholder="Most popular" /></label>
      <label><span>Trial days</span><input name="trialDays" type="number" min="0" value="${p.trialDays || 0}" /></label>
      ${
        editing
          ? `<label class="field field-check">
              <span>Listed in store</span>
              <span class="field-check-control">
                <input name="isActive" type="checkbox" ${p.isActive ? "checked" : ""} />
              </span>
            </label>`
          : `<label><span>Sort order</span><input name="sortOrder" type="number" value="${p.sortOrder ?? 100}" /></label>`
      }
      <label class="span-2"><span>Description</span><input name="description" value="${escapeAttr(p.description || "")}" placeholder="Who this plan is for" /></label>
      <label class="span-2"><span>Description (BN)</span><input name="descriptionBn" value="${escapeAttr(p.descriptionBn || "")}" placeholder="ঐচ্ছিক" /></label>
    </div>
    <div class="feat-block">
      <div class="field-label">Features included</div>
      ${featureChecks(editing ? `edit-${p.id}` : "create", p.features)}
    </div>`;
}

async function renderPlans() {
  const el = document.getElementById("view-plans");
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `<div class="bar"><h2>Plans</h2></div>
      <p class="error">Only SUPER_ADMIN can manage subscription plans and pricing.</p>`;
    return;
  }
  closeAdminModal();
  const plans = await api("/billing/plans/all");
  el.innerHTML = `
    <div class="bar">
      <h2>Subscription plans</h2>
      <button type="button" id="plan-create-open">Create plan</button>
    </div>
    <p class="lede muted">Catalog prices are in BDT. Seats and feature ticks become clinic entitlements. Checkout uses SSLCommerz.</p>
    <section class="billing-card-grid">
      ${
        plans.length
          ? plans
              .map(
                (p) => `<article class="card plan-tile" data-plan-id="${escapeAttr(p.id)}">
          <div class="plan-tile-top">
            <strong>${escapeHtml(p.name)}</strong>
            ${p.isActive ? '<span class="pill ok">Active</span>' : '<span class="pill bad">Off</span>'}
            ${p.badge ? `<span class="pill ok">${escapeHtml(p.badge)}</span>` : ""}
          </div>
          <p class="plan-tile-price">৳${Number(p.priceBdt).toLocaleString("en-BD")}<span> / ${p.intervalMonths || 1} mo</span></p>
          <p class="muted small">${planSeatText(p.maxDoctors)} doctors · ${planSeatText(p.maxAssistants)} assistants · ${
            Number(p.trialDays || 0) ? `${p.trialDays} trial day${Number(p.trialDays) === 1 ? "" : "s"}` : "No trial"
          }</p>
          <p class="muted small plan-tile-desc">${escapeHtml(p.description || "No description yet.")}</p>
          <div class="plan-tile-foot">
            <span class="muted small">${planFeatureCount(p.features)} features</span>
            <button type="button" class="secondary plan-edit">Edit plan</button>
          </div>
        </article>`
              )
              .join("")
          : `<div class="card empty-state"><p class="muted">No plans yet — create one to list it in the store.</p></div>`
      }
    </section>`;

  const openCreate = () => {
    const modal = openAdminModal({
      title: "Create plan",
      subtitle: "New catalog entry for the public store and clinic billing page.",
      wide: true,
      bodyHtml: `<form id="create-plan" class="stack">
        ${planFormHtml()}
        <div class="panel-actions">
          <button type="submit">Create plan</button>
          <p id="plan-create-msg" class="muted small" role="status"></p>
        </div>
      </form>`,
    });
    modal.querySelector("#create-plan")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const msg = modal.querySelector("#plan-create-msg");
      try {
        await api("/billing/plans", {
          method: "POST",
          body: JSON.stringify({
            name: String(fd.get("name") || "").trim(),
            nameBn: String(fd.get("nameBn") || "").trim() || undefined,
            priceBdt: Number(fd.get("priceBdt")),
            intervalMonths: Number(fd.get("intervalMonths") || 1),
            maxDoctors: fd.get("maxDoctors") ? Number(fd.get("maxDoctors")) : undefined,
            maxAssistants: fd.get("maxAssistants") ? Number(fd.get("maxAssistants")) : undefined,
            sortOrder: Number(fd.get("sortOrder") || 100),
            badge: String(fd.get("badge") || "").trim() || undefined,
            trialDays: Number(fd.get("trialDays") || 0),
            description: String(fd.get("description") || "").trim() || undefined,
            descriptionBn: String(fd.get("descriptionBn") || "").trim() || undefined,
            features: readFeatures(e.target),
          }),
        });
        await renderPlans();
      } catch (err) {
        if (msg) msg.textContent = err.message;
      }
    });
  };

  document.getElementById("plan-create-open")?.addEventListener("click", openCreate);

  el.querySelectorAll(".plan-edit").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.closest(".plan-tile")?.dataset.planId;
      const plan = plans.find((p) => p.id === id);
      if (!plan) return;
      const modal = openAdminModal({
        title: `Edit ${plan.name}`,
        subtitle: "Changes apply to the store catalog and clinic entitlements.",
        wide: true,
        bodyHtml: `<form id="edit-plan" class="stack" data-plan-id="${escapeAttr(plan.id)}">
          ${planFormHtml(plan)}
          <div class="panel-actions">
            <button type="submit">Save changes</button>
            <p id="plan-edit-msg" class="muted small" role="status"></p>
          </div>
        </form>`,
      });
      modal.querySelector("#edit-plan")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const form = e.target;
        const msg = modal.querySelector("#plan-edit-msg");
        const fd = new FormData(form);
        try {
          await api(`/billing/plans/${plan.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              name: String(fd.get("name") || "").trim(),
              nameBn: String(fd.get("nameBn") || "").trim() || null,
              priceBdt: Number(fd.get("priceBdt")),
              intervalMonths: Number(fd.get("intervalMonths") || 1),
              maxDoctors: fd.get("maxDoctors") ? Number(fd.get("maxDoctors")) : null,
              maxAssistants: fd.get("maxAssistants") ? Number(fd.get("maxAssistants")) : null,
              isActive: form.querySelector('input[name="isActive"]')?.checked === true,
              badge: String(fd.get("badge") || "").trim() || null,
              trialDays: Number(fd.get("trialDays") || 0),
              description: String(fd.get("description") || "").trim() || null,
              descriptionBn: String(fd.get("descriptionBn") || "").trim() || null,
              features: readFeatures(form),
            }),
          });
          await renderPlans();
        } catch (err) {
          if (msg) msg.textContent = err.message;
        }
      });
    });
  });
}

function escapeAttr(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtml(s) {
  return escapeAttr(s).replace(/'/g, "&#39;");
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

function gatewayPaymentOpen(sub) {
  const status = sub.payments?.[0]?.status;
  return status === "INITIATED" || status === "PENDING" || status === "REVIEW" || status === "PAID";
}

function subscriptionPayHint(sub) {
  const pay = sub.payments?.[0];
  if (sub.status === "ACTIVE" && pay?.status === "PAID") {
    return "Activated automatically by SSLCommerz.";
  }
  if (pay?.status === "PAID") return "Payment confirmed. Clinic activation is applied automatically.";
  if (pay?.status === "REVIEW") return "Payment is held for risk review. Approve it in the gateway list to activate the clinic.";
  if (pay?.status === "PENDING" || pay?.status === "INITIATED") {
    return "Waiting for the clinic to finish SSLCommerz checkout. Activation happens automatically after payment.";
  }
  if (sub.status === "ACTIVE") return "Clinic plan is active.";
  return "No completed SSLCommerz payment yet. The clinic activates automatically after gateway payment.";
}

async function renderSubscriptions() {
  const el = document.getElementById("view-subscriptions");
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `<div class="bar"><h2>Subscriptions</h2></div>
      <p class="error">Only SUPER_ADMIN can activate clinic subscriptions.</p>`;
    return;
  }
  closeAdminModal();
  const status = el.dataset.filterStatus || "";
  const q = status ? `?status=${encodeURIComponent(status)}` : "";
  const [rows, gateway, payments] = await Promise.all([
    api(`/billing/subscriptions${q}`),
    api("/billing/gateway").catch(() => null),
    api("/billing/payments").catch(() => []),
  ]);
  const counts = rows.reduce((acc, s) => {
    acc[s.status] = (acc[s.status] || 0) + 1;
    return acc;
  }, {});
  const paidTotal = (payments || [])
    .filter((p) => p.status === "PAID")
    .reduce((sum, p) => sum + Number(p.amountBdt || 0), 0);
  const periodText = (s) =>
    `${s.currentPeriodStart ? new Date(s.currentPeriodStart).toLocaleDateString() : "—"} → ${
      s.currentPeriodEnd ? new Date(s.currentPeriodEnd).toLocaleDateString() : "—"
    }`;
  el.innerHTML = `
    <div class="bar">
      <h2>Clinic subscriptions</h2>
      <label class="inline"><span>Status</span>
        <select id="sub-status-filter">
          <option value="">All</option>
          ${["PENDING", "ACTIVE", "PAST_DUE", "CANCELLED"]
            .map((s) => `<option value="${s}" ${status === s ? "selected" : ""}>${s}</option>`)
            .join("")}
        </select>
      </label>
    </div>
    <p class="lede muted">SSLCommerz ${gateway?.sandbox ? "sandbox" : "live"} activates a clinic automatically after a validated payment. No Super Admin click is required. One subscription covers all clinic staff.</p>
    <div class="billing-kpis">
      <div class="card"><span class="muted small">Active</span><strong>${counts.ACTIVE || 0}</strong></div>
      <div class="card"><span class="muted small">Pending</span><strong>${counts.PENDING || 0}</strong></div>
      <div class="card"><span class="muted small">Past due</span><strong>${counts.PAST_DUE || 0}</strong></div>
      <div class="card"><span class="muted small">Collected</span><strong>৳${paidTotal.toLocaleString("en-BD")}</strong></div>
    </div>
    <section class="billing-card-grid">
      ${
        rows.length
          ? rows
              .map(
                (s) => `<article class="card sub-tile" data-sub-id="${escapeAttr(s.id)}">
          <div class="plan-tile-top">
            <strong>${escapeHtml(s.clinic?.name || "—")}</strong>
            ${statusPill(s.status)}
          </div>
          <p class="plan-tile-price">${escapeHtml(s.plan?.name || "—")}<span> · ৳${s.plan?.priceBdt ?? "—"} / ${s.plan?.intervalMonths || 1} mo</span></p>
          <p class="muted small">${escapeHtml(periodText(s))}</p>
          <div class="plan-tile-foot">
            <span class="muted small">${s.payments?.[0] ? `Payment ${escapeHtml(s.payments[0].status)}` : "No payment yet"}</span>
            <button type="button" class="secondary sub-open">Open</button>
          </div>
        </article>`
              )
              .join("")
          : `<div class="card empty-state"><p class="muted">No subscriptions yet.</p></div>`
      }
    </section>
    <section class="billing-pay-block">
      <div class="bar tight"><h3>Recent gateway payments</h3></div>
      <div class="billing-card-grid">
      ${
        payments.length
          ? payments
              .slice(0, 12)
              .map(
                (p) => `<article class="card pay-tile" data-pay-id="${escapeAttr(p.id)}">
            <div class="plan-tile-top">
              <strong>${escapeHtml(p.clinic?.name || "—")}</strong>
              ${statusPill(p.status)}
            </div>
            <p class="plan-tile-price">৳${Number(p.amountBdt || 0).toLocaleString("en-BD")}<span> · ${escapeHtml(p.plan?.name || "—")}</span></p>
            <p class="muted small">${escapeHtml(p.invoice?.number || "No invoice")}</p>
            <div class="plan-tile-foot">
              <span class="muted small">${escapeHtml(p.tranId || "—")}</span>
              <button type="button" class="secondary pay-open">Open</button>
            </div>
          </article>`
              )
              .join("")
          : `<div class="card empty-state"><p class="muted">No SSLCommerz payments yet.</p></div>`
      }
      </div>
    </section>`;

  document.getElementById("sub-status-filter").addEventListener("change", async (e) => {
    el.dataset.filterStatus = e.target.value;
    await renderSubscriptions();
  });

  const openSub = (id) => {
    const sub = rows.find((s) => s.id === id);
    if (!sub) return;
    const pay = sub.payments?.[0];
    const modal = openAdminModal({
      title: sub.clinic?.name || "Clinic subscription",
      subtitle: subscriptionPayHint(sub),
      bodyHtml: `
        <div class="admin-detail-grid">
          <div><span class="field-label">Status</span>${statusPill(sub.status)}</div>
          <div><span class="field-label">Plan</span><strong>${escapeHtml(sub.plan?.name || "—")}</strong><p class="muted small">৳${sub.plan?.priceBdt ?? "—"} / ${sub.plan?.intervalMonths || 1} mo</p></div>
          <div><span class="field-label">Period</span><p class="small">${escapeHtml(periodText(sub))}</p></div>
          <div><span class="field-label">Invite</span><p><code>${escapeHtml(sub.clinic?.inviteCode || "—")}</code></p></div>
          <div><span class="field-label">Phone</span><p class="small">${escapeHtml(sub.clinic?.phone || "No phone")}</p></div>
          <div><span class="field-label">Payment</span><p class="small">${
            pay
              ? `${escapeHtml(pay.gateway)} · ${escapeHtml(pay.status)} · ${escapeHtml(pay.tranId)}`
              : "No gateway payment yet"
          }</p></div>
        </div>
        <div class="panel-actions">
          ${
            sub.status !== "ACTIVE" && !gatewayPaymentOpen(sub)
              ? `<button type="button" class="secondary sub-activate">Record offline payment</button>`
              : ""
          }
          <button type="button" class="ghost sub-cancel" ${sub.status === "CANCELLED" ? "disabled" : ""}>Cancel subscription</button>
          <p id="sub-modal-msg" class="muted small" role="status"></p>
        </div>`,
    });
    modal.querySelector(".sub-activate")?.addEventListener("click", async () => {
      const msg = modal.querySelector("#sub-modal-msg");
      try {
        await api(`/billing/subscriptions/${sub.id}/activate`, {
          method: "POST",
          body: JSON.stringify({
            paymentNote: "Offline payment recorded by Super Admin",
          }),
        });
        await renderSubscriptions();
      } catch (err) {
        if (msg) msg.textContent = err.message;
      }
    });
    modal.querySelector(".sub-cancel")?.addEventListener("click", async () => {
      if (!confirm("Cancel this clinic subscription?")) return;
      const msg = modal.querySelector("#sub-modal-msg");
      try {
        await api(`/billing/subscriptions/${sub.id}/cancel`, {
          method: "POST",
          body: "{}",
        });
        await renderSubscriptions();
      } catch (err) {
        if (msg) msg.textContent = err.message;
      }
    });
  };

  const openPay = (id) => {
    const pay = (payments || []).find((p) => p.id === id);
    if (!pay) return;
    const modal = openAdminModal({
      title: pay.clinic?.name || "Gateway payment",
      subtitle: `${pay.gateway || "SSLCommerz"} · ${pay.tranId || "No transaction id"}`,
      bodyHtml: `
        <div class="admin-detail-grid">
          <div><span class="field-label">Status</span>${statusPill(pay.status)}</div>
          <div><span class="field-label">Amount</span><strong>৳${Number(pay.amountBdt || 0).toLocaleString("en-BD")}</strong></div>
          <div><span class="field-label">Plan</span><p>${escapeHtml(pay.plan?.name || "—")}</p></div>
          <div><span class="field-label">Invoice</span><p class="small">${escapeHtml(pay.invoice?.number || "—")}</p></div>
        </div>
        ${
          pay.status === "REVIEW"
            ? `<div class="panel-actions"><button type="button" class="pay-approve">Approve held payment</button><p id="pay-modal-msg" class="muted small" role="status"></p></div>`
            : ""
        }`,
    });
    modal.querySelector(".pay-approve")?.addEventListener("click", async () => {
      const msg = modal.querySelector("#pay-modal-msg");
      try {
        await api(`/billing/payments/${pay.id}/approve-review`, {
          method: "POST",
          body: "{}",
        });
        await renderSubscriptions();
      } catch (err) {
        if (msg) msg.textContent = err.message;
      }
    });
  };

  el.querySelectorAll(".sub-open").forEach((btn) => {
    btn.addEventListener("click", () => openSub(btn.closest(".sub-tile")?.dataset.subId));
  });
  el.querySelectorAll(".pay-open").forEach((btn) => {
    btn.addEventListener("click", () => openPay(btn.closest(".pay-tile")?.dataset.payId));
  });
}

async function renderReleases() {
  const el = document.getElementById("view-releases");
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `<div class="bar"><h2>Desktop releases</h2></div>
      <p class="error">Only SUPER_ADMIN can publish installer URLs.</p>`;
    return;
  }
  const [rows, feed] = await Promise.all([
    api("/releases"),
    api("/releases/feed-status").catch(() => null),
  ]);
  const feedUrl = feed?.feedUrl || "(API)/updates/desktop";
  const feedReady = !!feed?.hasLatestYml;
  el.innerHTML = `
    <div class="bar"><h2>Desktop releases</h2></div>
    <p class="lede muted">Upload the NSIS build onto the API feed so every packaged doctor app can auto-update. Store download CTA uses the same latest release.</p>

    <section class="card billing-panel">
      <header class="panel-head">
        <h3>Update feed status</h3>
        <p class="muted small">${
          feedReady
            ? `Ready — v${escapeHtml(feed.latestYmlVersion || "?")} · ${escapeHtml(String(feed.files?.length || 0))} file(s)`
            : "No latest.yml yet — publish a feed below or run scripts/publish-desktop-update.ps1"
        }</p>
      </header>
      <p class="url-line"><code>${escapeHtml(feedUrl)}</code></p>
    </section>

    <section class="card billing-panel">
      <header class="panel-head">
        <h3>Publish update feed</h3>
        <p class="muted small">Upload <code>ClinicalOS-Setup-*.exe</code> + <code>latest.yml</code> from <code>apps/desktop/release/</code>. Optional blockmap for differential updates.</p>
      </header>
      <form id="publish-feed" class="stack">
        <div class="form-grid form-grid-2">
          <label><span>Installer (.exe)</span><input name="installer" type="file" accept=".exe" required /></label>
          <label><span>latest.yml</span><input name="latestYml" type="file" accept=".yml,.yaml" required /></label>
          <label class="span-2"><span>Blockmap (optional)</span><input name="blockmap" type="file" accept=".blockmap" /></label>
          <label><span>Version override</span><input name="version" placeholder="from latest.yml if empty" /></label>
          <label class="span-2"><span>Release notes</span><textarea name="releaseNotes" rows="2"></textarea></label>
          <label class="field field-check">
            <span>Store download CTA</span>
            <span class="field-check-control">
              <input name="isLatest" type="checkbox" checked />
              <span class="field-check-caption">Mark as latest</span>
            </span>
          </label>
        </div>
        <div class="panel-actions">
          <button type="submit">Upload &amp; publish feed</button>
          <p id="feed-msg" class="muted small" role="status"></p>
        </div>
      </form>
    </section>

    <section class="card billing-panel">
      <header class="panel-head">
        <h3>Register URL only</h3>
        <p class="muted small">If the .exe is already hosted elsewhere, register metadata without uploading.</p>
      </header>
      <form id="create-release" class="stack">
        <div class="form-grid form-grid-2">
          <label><span>Version</span><input name="version" required placeholder="0.1.0" /></label>
          <label><span>File name</span><input name="fileName" required placeholder="ClinicalOS-Setup-0.1.0.exe" /></label>
          <label class="span-2"><span>Download URL</span><input name="downloadUrl" required placeholder="https://…/ClinicalOS-Setup.exe" /></label>
          <label class="span-2"><span>SHA-256 (optional)</span><input name="sha256" placeholder="hex digest" /></label>
          <label class="span-2"><span>Release notes</span><textarea name="releaseNotes" rows="3"></textarea></label>
          <label class="field field-check">
            <span>Store download CTA</span>
            <span class="field-check-control">
              <input name="isLatest" type="checkbox" checked />
              <span class="field-check-caption">Mark as latest</span>
            </span>
          </label>
        </div>
        <div class="panel-actions">
          <button type="submit">Publish release</button>
          <p id="release-msg" class="muted small" role="status"></p>
        </div>
      </form>
    </section>

    <section class="billing-list">
      <div class="bar tight">
        <h3>Published builds</h3>
        <span class="muted small">${rows.length} release${rows.length === 1 ? "" : "s"}</span>
      </div>
      ${
        rows.length
          ? rows
              .map((r) => {
                const href = safeHttpUrl(r.downloadUrl);
                return `<article class="card release-card" data-rel-id="${r.id}">
          <div class="release-card-main">
            <div>
              <div class="sub-card-title">
                <strong>v${escapeHtml(r.version)}</strong>
                ${r.isLatest ? '<span class="pill ok">Latest</span>' : ""}
              </div>
              <p class="muted small meta-line">${escapeHtml(r.fileName)}</p>
              <p class="url-line">
                ${
                  href
                    ? `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.downloadUrl)}</a>`
                    : `<span class="muted">${escapeHtml(r.downloadUrl || "—")}</span>`
                }
              </p>
            </div>
            <div class="release-card-meta">
              <span class="field-label">Published</span>
              <span class="small">${r.publishedAt ? new Date(r.publishedAt).toLocaleString() : "—"}</span>
              ${
                r.isLatest
                  ? ""
                  : `<button type="button" class="ghost rel-latest">Make latest</button>`
              }
            </div>
          </div>
        </article>`;
              })
              .join("")
          : `<div class="card empty-state"><p class="muted">No releases published.</p></div>`
      }
    </section>`;

  document.getElementById("publish-feed").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const msg = document.getElementById("feed-msg");
    const fd = new FormData();
    const installer = form.installer?.files?.[0];
    const latestYml = form.latestYml?.files?.[0];
    const blockmap = form.blockmap?.files?.[0];
    if (!installer || !latestYml) {
      msg.textContent = "Installer and latest.yml are required.";
      return;
    }
    fd.append("installer", installer);
    fd.append("latestYml", latestYml);
    if (blockmap) fd.append("blockmap", blockmap);
    const version = String(form.version?.value || "").trim();
    if (version) fd.append("version", version);
    const notes = String(form.releaseNotes?.value || "").trim();
    if (notes) fd.append("releaseNotes", notes);
    fd.append("isLatest", form.isLatest?.checked ? "true" : "false");
    msg.textContent = "Uploading…";
    try {
      const res = await apiUpload("/releases/publish-feed", fd);
      msg.textContent = `Published v${res?.release?.version || "?"} → ${res?.feedUrl || feedUrl}`;
      await renderReleases();
    } catch (err) {
      msg.textContent = err.message || "Upload failed";
    }
  });

  document.getElementById("create-release").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById("release-msg");
    try {
      await api("/releases", {
        method: "POST",
        body: JSON.stringify({
          version: String(fd.get("version") || "").trim(),
          fileName: String(fd.get("fileName") || "").trim(),
          downloadUrl: String(fd.get("downloadUrl") || "").trim(),
          sha256: String(fd.get("sha256") || "").trim() || undefined,
          releaseNotes: String(fd.get("releaseNotes") || "").trim() || undefined,
          platform: "win",
          isLatest: fd.get("isLatest") === "on",
        }),
      });
      msg.textContent = "Release published.";
      await renderReleases();
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  el.querySelectorAll(".rel-latest").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest(".release-card").dataset.relId;
      try {
        await api(`/releases/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ isLatest: true }),
        });
        await renderReleases();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function escHtml(v) {
  return String(v || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

/** Normalize list endpoints that may return an array or { items, total, page, take }. */
function asPage(data, fallbackTake = 25) {
  if (Array.isArray(data)) {
    return {
      items: data,
      total: data.length,
      page: 1,
      take: data.length || fallbackTake,
      pageCount: 1,
    };
  }
  const items = Array.isArray(data?.items) ? data.items : [];
  const take = Number(data?.take) || fallbackTake;
  const total = Number(data?.total) || items.length;
  const page = Number(data?.page) || 1;
  return {
    items,
    total,
    page,
    take,
    pageCount: Number(data?.pageCount) || Math.max(1, Math.ceil(total / take)),
  };
}

const usersUi = { q: "", role: "", status: "all", page: 1, take: 25 };
const chambersUi = { q: "", page: 1, take: 25 };
const medicinesUi = { q: "", filter: "all", page: 1, take: 25 };
const otpUi = { q: "", page: 1, take: 25 };
const auditUi = { page: 1, take: 25 };
const syncUi = { filter: "open", page: 1, take: 25 };

function pagerHtml({ page, pageCount, total, take, idPrefix }) {
  const from = total === 0 ? 0 : (page - 1) * take + 1;
  const to = Math.min(total, page * take);
  return `<div class="pager" data-pager="${escHtml(idPrefix)}">
    <span class="muted small">${from}–${to} of ${total}</span>
    <div class="pager-btns">
      <button type="button" class="secondary" data-page-go="${page - 1}" ${page <= 1 ? "disabled" : ""}>Previous</button>
      <span class="small">Page ${page} / ${pageCount}</span>
      <button type="button" class="secondary" data-page-go="${page + 1}" ${page >= pageCount ? "disabled" : ""}>Next</button>
    </div>
  </div>`;
}

/**
 * Searchable multi-select for chambers (chips + typeahead).
 * Avoids rendering thousands of checkboxes.
 */
function mountChamberMultiSelect(root, initial = []) {
  const chipsEl = root.querySelector("[data-chips]");
  const input = root.querySelector("input[data-chamber-search]");
  const list = root.querySelector(".combo-list");
  const selected = new Map(
    (initial || []).filter((c) => c?.id).map((c) => [c.id, { id: c.id, name: c.name || c.id }])
  );
  let timer = 0;
  let req = 0;

  const renderChips = () => {
    if (!selected.size) {
      chipsEl.innerHTML = `<span class="muted small">No chambers selected</span>`;
      return;
    }
    chipsEl.innerHTML = [...selected.values()]
      .map(
        (c) =>
          `<button type="button" class="ms-chip" data-remove="${escHtml(c.id)}" title="Remove">
            ${escHtml(c.name)} <span aria-hidden="true">×</span>
          </button>`
      )
      .join("");
  };

  const hide = () => {
    list.hidden = true;
    list.innerHTML = "";
  };

  const renderItems = (items) => {
    const open = items.filter((c) => !selected.has(c.id));
    if (!open.length) {
      list.innerHTML = `<li class="combo-empty">No more matches</li>`;
      list.hidden = false;
      return;
    }
    list.innerHTML = open
      .map(
        (c) =>
          `<li role="option" tabindex="-1" data-id="${escHtml(c.id)}" data-name="${escHtml(c.name)}">${escHtml(
            c.name
          )}${c.address ? `<span class="combo-meta">${escHtml(c.address)}</span>` : ""}</li>`
      )
      .join("");
    list.hidden = false;
  };

  const fetchItems = async () => {
    const id = ++req;
    const params = new URLSearchParams({ take: "20", page: "1" });
    const q = String(input.value || "").trim();
    if (q) params.set("q", q);
    try {
      const data = asPage(await api(`/chambers?${params}`));
      if (id !== req) return;
      renderItems(data.items);
    } catch {
      if (id !== req) return;
      list.innerHTML = `<li class="combo-empty">Chamber search failed</li>`;
      list.hidden = false;
    }
  };

  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void fetchItems(), 180);
  };

  chipsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove]");
    if (!btn) return;
    selected.delete(btn.dataset.remove);
    renderChips();
  });

  input.addEventListener("focus", () => void fetchItems());
  input.addEventListener("input", schedule);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
    if (e.key === "Backspace" && !input.value && selected.size) {
      const last = [...selected.keys()].pop();
      selected.delete(last);
      renderChips();
    }
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-id]");
    if (!li) return;
    e.preventDefault();
    selected.set(li.dataset.id, { id: li.dataset.id, name: li.dataset.name });
    input.value = "";
    renderChips();
    hide();
  });
  input.addEventListener("blur", () => {
    window.setTimeout(hide, 140);
  });

  renderChips();
  return {
    getIds: () => [...selected.keys()],
    setSelected: (rows) => {
      selected.clear();
      for (const c of rows || []) {
        if (c?.id) selected.set(c.id, { id: c.id, name: c.name || c.id });
      }
      renderChips();
    },
  };
}

function chamberPickerHtml(id) {
  return `<div class="ms-pick" data-chamber-pick="${escHtml(id)}">
    <div class="ms-chips" data-chips></div>
    <div class="combo">
      <input type="search" data-chamber-search placeholder="Search chambers to add…" autocomplete="off" />
      <ul class="combo-list" hidden></ul>
    </div>
    <p class="muted small">Type to search — selected chambers appear as chips. Scales to thousands of chambers.</p>
  </div>`;
}

/** Float a dropdown above overflow-clipped parents (Pharma bind table / compact doctor box). */
const anchoredLists = new Set();

function placeAnchoredList(anchor, list, maxHeight = 220) {
  if (!anchor || !list || list.hidden) return;
  const rect = anchor.getBoundingClientRect();
  const gap = 4;
  const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
  const spaceAbove = rect.top - gap - 8;
  const openBelow = spaceBelow >= 96 || spaceBelow >= spaceAbove;
  const avail = Math.max(96, openBelow ? spaceBelow : spaceAbove);
  list.style.position = "fixed";
  list.style.left = `${Math.max(8, rect.left)}px`;
  list.style.right = "auto";
  list.style.width = `${Math.max(160, rect.width)}px`;
  list.style.zIndex = "80";
  list.style.maxHeight = `${Math.min(maxHeight, avail)}px`;
  if (openBelow) {
    list.style.top = `${rect.bottom + gap}px`;
    list.style.bottom = "auto";
  } else {
    list.style.top = "auto";
    list.style.bottom = `${window.innerHeight - rect.top + gap}px`;
  }
}

function clearAnchoredList(list) {
  if (!list) return;
  for (const item of [...anchoredLists]) {
    if (item.list === list) anchoredLists.delete(item);
  }
  list.style.position = "";
  list.style.left = "";
  list.style.right = "";
  list.style.width = "";
  list.style.top = "";
  list.style.bottom = "";
  list.style.zIndex = "";
  list.style.maxHeight = "";
}

function showAnchoredList(anchor, list, maxHeight = 220) {
  if (!anchor || !list) return;
  for (const item of [...anchoredLists]) {
    if (item.list === list) anchoredLists.delete(item);
  }
  anchoredLists.add({ anchor, list, maxHeight });
  placeAnchoredList(anchor, list, maxHeight);
}

function repositionAnchoredLists() {
  for (const item of [...anchoredLists]) {
    if (!item.list.isConnected || item.list.hidden || !item.anchor.isConnected) {
      anchoredLists.delete(item);
      continue;
    }
    placeAnchoredList(item.anchor, item.list, item.maxHeight);
  }
}

if (!placeAnchoredList._bound) {
  placeAnchoredList._bound = true;
  window.addEventListener("resize", repositionAnchoredLists);
  window.addEventListener("scroll", repositionAnchoredLists, true);
}

/** Searchable doctor picker — assigned doctors in a dropdown + typeahead. Never lists all doctors. */
function doctorSearchPickHtml(nameAttr, emptyMsg, copy = {}) {
  return `<div class="doc-pick" data-doc-pick="${escHtml(nameAttr)}"
      data-assigned-none="${escHtml(copy.assignedNone || "No doctors assigned")}"
      data-assigned-one="${escHtml(copy.assignedOne || "1 doctor assigned")}"
      data-assigned-n="${escHtml(copy.assignedN || "{n} doctors assigned")}"
      data-remove-label="${escHtml(copy.removeDoctor || "Remove doctor")}">
    <div class="doc-pick-assigned">
      <button type="button" class="doc-pick-toggle" data-doc-toggle aria-expanded="false" aria-haspopup="listbox">
        <span data-doc-summary>${escHtml(copy.assignedNone || "No doctors assigned")}</span>
        <span class="doc-pick-caret" aria-hidden="true">▾</span>
      </button>
      <ul class="doc-pick-assigned-list" data-doc-assigned role="listbox" hidden></ul>
    </div>
    <div class="doc-pick-search">
      <input type="search" data-doc-q maxlength="80" autocomplete="off" spellcheck="false"
        placeholder="${escHtml(copy.searchPh || "Search doctors by name…")}" />
      <ul class="doc-pick-list" data-doc-list role="listbox" hidden></ul>
    </div>
    <p class="muted small doc-pick-hint">${escHtml(
      copy.searchHint ||
        "Type a name to find doctors. Assigned doctors stay in the dropdown — not the whole clinic list."
    )}</p>
    <p class="muted small doc-pick-empty" data-doc-empty hidden>${escHtml(emptyMsg)}</p>
  </div>`;
}

/**
 * @param {HTMLElement} root
 * @param {{ selected: Array<{id:string,fullName?:string,email?:string,phone?:string,isActive?:boolean}>, nameAttr: string, emptyMsg?: string, onChange?: (docs: object[]) => void }} opts
 */
function mountDoctorSearchPick(root, opts) {
  const wrap = root.querySelector(`[data-doc-pick="${opts.nameAttr}"]`) || root;
  if (!wrap || wrap.dataset.docPickMounted === "1") return;
  wrap.dataset.docPickMounted = "1";
  const assignedEl = wrap.querySelector("[data-doc-assigned]");
  const toggle = wrap.querySelector("[data-doc-toggle]");
  const summaryEl = wrap.querySelector("[data-doc-summary]");
  const input = wrap.querySelector("[data-doc-q]");
  const list = wrap.querySelector("[data-doc-list]");
  const emptyEl = wrap.querySelector("[data-doc-empty]");
  /** @type {Map<string, {id:string,fullName?:string,email?:string,phone?:string,isActive?:boolean}>} */
  const selected = new Map();
  (opts.selected || []).forEach((d) => {
    if (d?.id) selected.set(d.id, d);
  });
  let timer = 0;
  let req = 0;

  const labelOf = (d) => d.fullName || d.email || d.phone || d.id;

  // The first paint only shows saved doctors; it must not trigger an autosave.
  let mounted = false;
  const notify = () => {
    if (mounted) opts.onChange?.([...selected.values()]);
  };

  const assignedSummary = (count) => {
    if (!count) return wrap.dataset.assignedNone || "No doctors assigned";
    if (count === 1) return wrap.dataset.assignedOne || "1 doctor assigned";
    return String(wrap.dataset.assignedN || "{n} doctors assigned").replace("{n}", String(count));
  };

  const hideAssigned = () => {
    if (!assignedEl) return;
    assignedEl.hidden = true;
    toggle?.setAttribute("aria-expanded", "false");
    clearAnchoredList(assignedEl);
  };

  const showAssigned = () => {
    if (!assignedEl || !toggle) return;
    assignedEl.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    showAnchoredList(toggle, assignedEl, 220);
  };

  const paintAssigned = () => {
    const rows = [...selected.values()];
    if (summaryEl) summaryEl.textContent = assignedSummary(rows.length);
    if (!assignedEl) {
      notify();
      return;
    }
    if (!rows.length) {
      assignedEl.innerHTML = `<li class="doc-pick-empty-row">${escHtml(
        wrap.dataset.assignedNone || "No doctors assigned"
      )}</li>`;
      if (emptyEl) emptyEl.hidden = true;
      if (!assignedEl.hidden) showAssigned();
      notify();
      return;
    }
    const removeLabel = wrap.dataset.removeLabel || "Remove doctor";
    assignedEl.innerHTML = rows
      .map(
        (d) => `<li class="doc-assigned-row" data-id="${escHtml(d.id)}">
          <span class="doc-assigned-name">${escHtml(labelOf(d))}</span>
          <button type="button" class="doc-assigned-x" data-remove-doc aria-label="${escHtml(removeLabel)}">×</button>
          <input type="hidden" name="${escHtml(opts.nameAttr)}" value="${escHtml(d.id)}" />
        </li>`
      )
      .join("");
    if (!assignedEl.hidden) showAssigned();
    notify();
  };

  const hideList = () => {
    if (!list) return;
    list.hidden = true;
    list.innerHTML = "";
    clearAnchoredList(list);
  };

  const showResults = (items) => {
    if (!list) return;
    const available = items.filter((d) => d?.id && !selected.has(d.id) && d.isActive !== false);
    if (!available.length) {
      list.innerHTML = `<li class="doc-pick-empty-row">No matching doctors</li>`;
      list.hidden = false;
      showAnchoredList(input, list, 220);
      return;
    }
    list.innerHTML = available
      .slice(0, 20)
      .map(
        (d) =>
          `<li role="option" tabindex="-1" data-id="${escHtml(d.id)}" data-name="${escHtml(
            labelOf(d)
          )}">${escHtml(labelOf(d))}</li>`
      )
      .join("");
    list.hidden = false;
    showAnchoredList(input, list, 220);
  };

  const search = async (q) => {
    const id = ++req;
    const query = String(q || "").trim();
    if (query.length < 1) {
      hideList();
      return;
    }
    try {
      const raw = await api(
        `/users?role=DOCTOR&status=all&q=${encodeURIComponent(query)}&take=20&page=1`
      );
      if (id !== req) return;
      showResults(asPage(raw).items);
    } catch {
      if (id !== req) return;
      list.innerHTML = `<li class="doc-pick-empty-row">Could not search doctors</li>`;
      list.hidden = false;
      showAnchoredList(input, list, 220);
    }
  };

  const addDoctor = (d) => {
    if (!d?.id || selected.has(d.id)) return;
    selected.set(d.id, d);
    paintAssigned();
    if (input) input.value = "";
    hideList();
  };

  toggle?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (assignedEl?.hidden) showAssigned();
    else hideAssigned();
  });

  assignedEl?.addEventListener("mousedown", (e) => {
    const btn = e.target.closest("[data-remove-doc]");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const id = btn.closest(".doc-assigned-row")?.dataset.id;
    if (!id) return;
    selected.delete(id);
    paintAssigned();
  });

  if (!mountDoctorSearchPick._closeBound) {
    mountDoctorSearchPick._closeBound = true;
    document.addEventListener("click", (e) => {
      document.querySelectorAll("[data-doc-assigned]").forEach((panel) => {
        if (panel.hidden) return;
        const host = panel.closest(".doc-pick");
        if (host && host.contains(e.target)) return;
        panel.hidden = true;
        host?.querySelector("[data-doc-toggle]")?.setAttribute("aria-expanded", "false");
        clearAnchoredList(panel);
      });
    });
  }

  input?.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void search(input.value), 160);
  });
  input?.addEventListener("focus", () => {
    if (String(input.value || "").trim()) void search(input.value);
  });
  input?.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      hideList();
      hideAssigned();
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      list?.querySelector("li[data-id]")?.focus?.();
    }
  });
  list?.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-id]");
    if (!li) return;
    e.preventDefault();
    addDoctor({
      id: li.dataset.id,
      fullName: li.dataset.name,
    });
  });
  input?.addEventListener("blur", () => {
    window.setTimeout(hideList, 140);
  });

  paintAssigned();
  mounted = true;
  if (emptyEl && !(opts.selected || []).length && opts.emptyMsg) {
    // Keep empty clinic hint only when search returned nothing useful later; hide by default.
    emptyEl.hidden = true;
  }
}

/** Resolve selected doctor ids to display names (pages through API; does not dump the whole clinic). */
async function resolveDoctorsByIds(ids) {
  const want = new Set((ids || []).map(String).filter(Boolean));
  /** @type {Map<string, object>} */
  const found = new Map();
  if (!want.size) return [];
  let page = 1;
  let pageCount = 1;
  while (page <= pageCount && found.size < want.size && page <= 20) {
    const raw = await api(`/users?role=DOCTOR&status=all&take=100&page=${page}`);
    const p = asPage(raw);
    pageCount = Math.max(1, Number(p.pageCount) || 1);
    for (const d of p.items) {
      if (want.has(d.id)) found.set(d.id, d);
    }
    page += 1;
  }
  return [...want].map(
    (id) => found.get(id) || { id, fullName: `Doctor ${id.slice(0, 8)}…` }
  );
}

/** Catalog dropdown (type to filter, must pick a list row — free text does not count). */
function mountFacetCombo({
  wrap,
  field,
  getFilters,
  onPick,
  initial = "",
}) {
  const input = wrap.querySelector("input");
  const list = wrap.querySelector(".combo-list");
  const toggle = wrap.querySelector("[data-combo-toggle]");
  let selected = String(initial || "").trim();
  let timer = 0;
  let req = 0;
  let open = false;

  const setSelected = (value, announce = true) => {
    selected = String(value || "").trim();
    input.value = selected;
    wrap.classList.toggle("is-picked", Boolean(selected));
    wrap.classList.toggle("is-invalid", false);
    input.dataset.picked = selected ? "1" : "0";
    if (announce) onPick?.(selected);
  };

  const hide = () => {
    open = false;
    list.hidden = true;
    list.innerHTML = "";
    wrap.classList.remove("is-open");
    clearAnchoredList(list);
  };

  const renderItems = (items) => {
    if (!items.length) {
      list.innerHTML = `<li class="combo-empty">No matches in the medicine catalog</li>`;
      list.hidden = false;
      wrap.classList.add("is-open");
      open = true;
      showAnchoredList(wrap, list, 240);
      return;
    }
    list.innerHTML = items
      .map(
        (item) =>
          `<li role="option" tabindex="-1" data-value="${escHtml(item)}">${escHtml(item)}</li>`
      )
      .join("");
    list.hidden = false;
    wrap.classList.add("is-open");
    open = true;
    showAnchoredList(wrap, list, 240);
  };

  const fetchItems = async (browse = false) => {
    const id = ++req;
    const filters = getFilters() || {};
    const params = new URLSearchParams({ field, take: "40" });
    const typed = String(input.value || "").trim();
    // When browsing with an already-picked value, show a wider list (don't lock to that one name).
    const q = browse && typed === selected ? "" : typed;
    if (q) params.set("q", q);
    if (filters.brand) params.set("brand", filters.brand);
    if (filters.generic) params.set("generic", filters.generic);
    if (filters.company) params.set("company", filters.company);
    try {
      const raw = await api(`/medicines/facets?${params}`);
      if (id !== req) return;
      const items = Array.isArray(raw)
        ? raw
        : Array.isArray(raw?.items)
          ? raw.items
          : [];
      renderItems(items.map(String));
    } catch {
      if (id !== req) return;
      list.innerHTML = `<li class="combo-empty">Could not load catalog list — check connection and try again</li>`;
      list.hidden = false;
      wrap.classList.add("is-open");
      open = true;
      showAnchoredList(wrap, list, 240);
    }
  };

  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void fetchItems(false), 160);
  };

  const openList = () => {
    void fetchItems(true);
  };

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("autocomplete", "off");
  input.setAttribute("spellcheck", "false");

  input.addEventListener("focus", openList);
  input.addEventListener("click", openList);
  toggle?.addEventListener("mousedown", (e) => {
    e.preventDefault();
    input.focus();
    if (open) hide();
    else openList();
  });
  input.addEventListener("input", () => {
    if (String(input.value || "").trim() !== selected) {
      selected = "";
      input.dataset.picked = "0";
      wrap.classList.remove("is-picked");
      wrap.classList.add("is-invalid");
    }
    schedule();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) openList();
      list.querySelector("li[data-value]")?.focus?.();
    }
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-value]");
    if (!li) return;
    e.preventDefault();
    setSelected(li.dataset.value);
    hide();
  });
  input.addEventListener("blur", () => {
    window.setTimeout(() => {
      if (String(input.value || "").trim() !== selected) {
        input.value = selected;
        wrap.classList.toggle("is-invalid", !selected);
      }
      input.setAttribute("aria-expanded", "false");
      hide();
    }, 140);
  });

  const mo = new MutationObserver(() => {
    input.setAttribute("aria-expanded", list.hidden ? "false" : "true");
  });
  mo.observe(list, { attributes: true, attributeFilter: ["hidden"] });

  setSelected(initial, false);
  return {
    get value() {
      return selected;
    },
    setValue(v) {
      setSelected(v, false);
    },
    isPicked() {
      return Boolean(selected) && input.dataset.picked === "1";
    },
  };
}

function catalogComboHtml(kind, name, value, placeholder) {
  return `<div class="combo combo-catalog" data-combo="${escHtml(kind)}">
    <div class="combo-field">
      <input name="${escHtml(name)}" maxlength="160" value="${escHtml(value)}" placeholder="${escHtml(
        placeholder
      )}" />
      <button type="button" class="combo-toggle" data-combo-toggle aria-label="Open list">▾</button>
    </div>
    <ul class="combo-list" role="listbox" hidden></ul>
  </div>`;
}

async function renderPharmaBind() {
  const el = document.getElementById("view-pharma");
  if (!el) return;
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `<div class="bar"><h2>Pharma bind</h2></div>
      <p class="error">Only a Super Admin can pin a product for doctor search.</p>`;
    return;
  }
  const t = controlsCopy(state.lang).bind;
  let c;
  try {
    c = await api("/org/controls");
  } catch (err) {
    el.innerHTML = `<div class="bar"><h2>${escHtml(t.title)}</h2></div>
      <p class="error">${escHtml(err.message || "Could not load Pharma bind")}</p>`;
    return;
  }
  const spotMode = c.sponsorTargetMode === "selected" ? "selected" : "all";
  const pickCopy = {
    searchPh: t.searchPh || "Search doctors by name…",
    searchHint:
      t.searchHint ||
      "Type a name to find doctors. Assigned doctors stay in the dropdown — not the whole clinic list.",
    assignedNone: t.dropdownNone || "No doctors assigned",
    assignedOne: t.dropdownOne || "1 doctor assigned",
    assignedN: t.dropdownN || "{n} doctors assigned",
    removeDoctor: t.removeDoctor || "Remove doctor",
  };

  const emptyRule = () => ({
    id: "",
    brand: "",
    generic: "",
    company: "",
    targetMode: "all",
    doctorIds: [],
  });

  /** @type {Array<{id:string,brand:string,generic:string,company:string,targetMode:string,doctorIds:string[]}>} */
  let draftRules =
    Array.isArray(c.pharmaBindRules) && c.pharmaBindRules.length
      ? c.pharmaBindRules.map((r) => ({
          id: r.id || "",
          brand: r.brand || "",
          generic: r.generic || "",
          company: r.company || "",
          targetMode: r.targetMode === "selected" ? "selected" : "all",
          doctorIds: [...(r.doctorIds || [])],
        }))
      : [emptyRule()];

  /** Pre-resolve only already-selected doctors (never dump the full clinic). */
  const seedIds = [
    ...new Set([
      ...draftRules.flatMap((r) => r.doctorIds || []),
      ...(c.sponsorDoctorIds || []),
    ]),
  ];
  let doctorById = new Map();
  try {
    const resolved = await resolveDoctorsByIds(seedIds);
    doctorById = new Map(resolved.map((d) => [d.id, d]));
  } catch {
    doctorById = new Map();
  }

  /** @type {Array<{brand:{value:string,setValue:Function,isPicked:Function},generic:{value:string,setValue:Function,isPicked:Function},company:{value:string,setValue:Function,isPicked:Function}}>} */
  let ruleCombos = [];
  let bindSaveTimer = 0;
  let bindSaveSeq = 0;
  let lastBindSaveKey = "";

  const bindMsg = () => document.getElementById("pharma-bind-msg");

  const collectCompleteBindRules = () => {
    const cards = [...form.querySelectorAll(".bind-rule")];
    /** @type {Array<{id?:string,brand:string,generic:string,company:string,targetMode:string,doctorIds:string[]}>} */
    const rulesPayload = [];
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const combos = ruleCombos[i];
      if (!combos) continue;
      const brand = combos.brand.value;
      const generic = combos.generic.value;
      const company = combos.company.value;
      if (!brand && !generic && !company) continue;
      if (!combos.brand.isPicked() || !combos.generic.isPicked()) {
        return { error: t.pickRequired, rules: null };
      }
      if (company && !combos.company.isPicked()) {
        return { error: t.pickRequired, rules: null };
      }
      const modeSel = card.querySelector("[data-rule-target]");
      const targetMode = modeSel?.value === "selected" ? "selected" : "all";
      const doctorIds = [...card.querySelectorAll(`input[name="doctorIds_${i}"]`)].map((inp) =>
        String(inp.value)
      );
      if (targetMode === "selected" && !doctorIds.length) {
        return {
          error: t.needDoctors || "Select at least one doctor, or choose All doctors.",
          rules: null,
        };
      }
      const idVal = String(card.querySelector("[data-rule-id]")?.value || "").trim();
      rulesPayload.push({
        ...(idVal ? { id: idVal } : {}),
        brand,
        generic,
        company,
        targetMode,
        doctorIds,
      });
    }
    return { error: "", rules: rulesPayload };
  };

  const persistBinds = async () => {
    const msg = bindMsg();
    const enabled = form.querySelector('input[name="pharmaBindEnabled"]')?.checked === true;
    const collected = collectCompleteBindRules();
    if (collected.error) {
      if (msg) msg.textContent = collected.error;
      return;
    }
    const rulesPayload = collected.rules || [];
    if (enabled && !rulesPayload.length) {
      if (msg) msg.textContent = t.needProduct || "Add at least one product, or turn off product binds.";
      return;
    }
    const saveKey = JSON.stringify({ enabled, rules: rulesPayload });
    if (saveKey === lastBindSaveKey) return;
    const seq = ++bindSaveSeq;
    if (msg) msg.textContent = t.saving || "Saving…";
    try {
      const saved = await api("/org/controls", {
        method: "PUT",
        body: JSON.stringify({
          pharmaBindEnabled: enabled,
          pharmaBindRules: rulesPayload,
        }),
      });
      if (seq !== bindSaveSeq) return;
      lastBindSaveKey = saveKey;
      c.pharmaBindEnabled = enabled;
      c.pharmaBindRules = saved?.pharmaBindRules || rulesPayload;
      if (msg) {
        msg.textContent =
          t.savedLive ||
          "Saved — doctor web and desktop apply this bind on the next search, without a refresh.";
      }
    } catch (err) {
      if (seq !== bindSaveSeq) return;
      if (msg) msg.textContent = err.message || "Save failed";
    }
  };

  const scheduleBindSave = () => {
    window.clearTimeout(bindSaveTimer);
    bindSaveTimer = window.setTimeout(() => void persistBinds(), 280);
  };

  const ruleCardHtml = (rule, index) => {
    const mode = rule.targetMode === "selected" ? "selected" : "all";
    const previewLine = t.previewLine
      .replace("{q}", rule.generic || rule.brand || "omeprazole")
      .replace("{brand}", rule.brand || "Seclo");
    return `
      <article class="bind-rule" data-rule-index="${index}">
        <input type="hidden" data-rule-id value="${escHtml(rule.id)}" />
        <div class="bind-rule-row">
          <div class="bind-rule-cell">
            ${catalogComboHtml("company", `company_${index}`, rule.company, t.companyPh)}
          </div>
          <div class="bind-rule-cell">
            ${catalogComboHtml("brand", `brand_${index}`, rule.brand, t.brandPh)}
          </div>
          <div class="bind-rule-cell">
            ${catalogComboHtml("generic", `generic_${index}`, rule.generic, t.genericPh)}
          </div>
          <div class="bind-rule-cell bind-rule-target">
            <select data-rule-target aria-label="${escHtml(t.target)}">
              <option value="all" ${mode === "all" ? "selected" : ""}>${escHtml(t.targetAll)}</option>
              <option value="selected" ${mode === "selected" ? "selected" : ""}>${escHtml(t.targetSelected)}</option>
            </select>
          </div>
          <div class="bind-rule-cell bind-rule-actions">
            <button type="button" class="bind-rule-remove" data-remove-rule aria-label="${escHtml(
              t.removeRule
            )}" title="${escHtml(t.removeRule)}" ${
              draftRules.length <= 1 ? "disabled" : ""
            }>×</button>
          </div>
        </div>
        <p class="bind-rule-preview muted small" data-rule-preview>${escHtml(previewLine)}</p>
        <p class="bind-rule-count" data-rule-count></p>
        <div class="bind-doctors bind-doctors-compact" data-rule-doctors style="${
          mode === "selected" ? "" : "display:none"
        }">
          <span class="field-label">${escHtml(t.doctors)}</span>
          <p class="muted small bind-doctors-hint">${escHtml(
            t.doctorsHint || pickCopy.searchHint
          )}</p>
          ${doctorSearchPickHtml(`doctorIds_${index}`, t.noDoctors, pickCopy)}
        </div>
      </article>`;
  };

  el.innerHTML = `
    <section class="bind-hero">
      <p class="bind-kicker">${escHtml(t.kicker)}</p>
      <h2>${escHtml(t.title)}</h2>
      <p class="bind-lede">${escHtml(t.lede)}</p>
    </section>
    <form id="pharma-bind-form" class="bind-shell">
      <div class="bind-panel">
        <div class="bind-step-row">
          <div class="bind-step">${escHtml(t.stepProduct)}</div>
          <div class="bind-info">
            <button type="button" class="bind-info-btn" id="pharma-catalog-info" aria-expanded="false" aria-controls="pharma-catalog-hint" aria-label="${escHtml(t.catalogHintAria || "Catalog dropdown help")}">i</button>
            <div id="pharma-catalog-hint" class="bind-info-pop" hidden>${escHtml(t.catalogHint)}</div>
          </div>
        </div>
        <label class="bind-switch">
          <input name="pharmaBindEnabled" type="checkbox" ${c.pharmaBindEnabled ? "checked" : ""} />
          <span>${escHtml(t.enable)}</span>
        </label>
        <section class="bind-sponsor" aria-label="${escHtml(t.sponsorTitle)}">
          <strong>${escHtml(t.sponsorTitle)}</strong>
          <p class="muted small">${escHtml(t.sponsorHint)}</p>
          <div class="bind-sponsor-row">
            ${catalogComboHtml("sponsor-company", "bulkCompany", "", t.companyPh)}
            <select id="sponsor-target" aria-label="${escHtml(t.target)}">
              <option value="all">${escHtml(t.targetAll)}</option>
              <option value="selected">${escHtml(t.targetSelected)}</option>
            </select>
          </div>
          <div id="sponsor-doctors" class="bind-doctors bind-doctors-compact" style="display:none">${doctorSearchPickHtml("sponsorBulkDoctorIds", t.noDoctors, pickCopy)}</div>
          <div id="sponsor-brands" hidden>
            <div class="bind-sponsor-tools">
              <input type="search" id="sponsor-brand-filter" placeholder="${escHtml(t.sponsorFilterPh)}" aria-label="${escHtml(t.sponsorFilterPh)}" autocomplete="off" />
              <span class="muted small" id="sponsor-count"></span>
              <button type="button" id="sponsor-add" disabled>${escHtml(t.sponsorAdd.replace("{n}", "0"))}</button>
            </div>
            <div id="sponsor-brand-list" class="bind-sponsor-list"></div>
          </div>
        </section>
        <div class="bind-filter">
          <label class="field bind-filter-field">
            <span>${escHtml(t.filterProducts || "Find a product")}</span>
            <input type="search" id="pharma-bind-filter" maxlength="80" autocomplete="off" spellcheck="false"
              placeholder="${escHtml(t.filterProductsPh || "Search brand, generic, company, or doctor…")}" />
          </label>
          <p class="bind-filter-meta" id="pharma-bind-filter-meta"></p>
        </div>
        <div class="bind-table" role="table" aria-label="${escHtml(t.stepProduct)}">
          <div class="bind-table-head" role="row">
            <span>${escHtml(t.colCompany || "Company")}</span>
            <span>${escHtml(t.colBrand || "Brand")}</span>
            <span>${escHtml(t.colGeneric || "Generic")}</span>
            <span>${escHtml(t.colDoctors || "Doctors")}</span>
            <span class="bind-table-head-action" aria-hidden="true"></span>
          </div>
          <div id="pharma-bind-rules" class="bind-rules"></div>
          <p class="bind-filter-empty" id="pharma-bind-filter-empty" hidden>${escHtml(
            t.filterProductsEmpty || "No products match this search."
          )}</p>
        </div>
        <button type="button" class="bind-add-rule" id="pharma-add-rule">${escHtml(t.addRule)}</button>
        <footer class="bind-footer bind-footer-inpanel">
          <span id="pharma-bind-msg" class="muted small">${escHtml(
            t.autoSaveHint || "Changes save automatically — doctor web and desktop pick them up within a few seconds."
          )}</span>
        </footer>
      </div>
    </form>

    <form id="pharma-spotlight-form" class="bind-shell" style="margin-top:18px">
      <div class="bind-panel bind-panel-spotlight">
        <div class="bind-step">${escHtml(t.stepSpotlight)}</div>
        <p class="bind-spotlight-lede">${escHtml(t.spotlightLede)}</p>
        <label class="bind-switch">
          <input name="sponsorEnabled" type="checkbox" ${c.sponsorEnabled ? "checked" : ""} />
          <span>${escHtml(t.spotlightEnable)}</span>
        </label>
        <div class="bind-filter">
          <label class="field bind-filter-field">
            <span>${escHtml(t.filterSpotlight || "Find spotlight assignment")}</span>
            <input type="search" id="pharma-spotlight-filter" maxlength="80" autocomplete="off" spellcheck="false"
              placeholder="${escHtml(t.filterSpotlightPh || "Search ad title, caption, or doctor…")}" />
          </label>
          <p class="bind-filter-meta" id="pharma-spotlight-filter-meta"></p>
        </div>
        <p class="bind-filter-empty" id="pharma-spotlight-filter-empty" hidden>${escHtml(
          t.filterSpotlightEmpty || "No spotlight matches this search."
        )}</p>
        <div class="bind-scroll bind-scroll-spotlight bind-spotlight-body">
          <div class="bind-fields bind-fields-2">
            <label class="field"><span>Ad title</span>
              <input name="sponsorTitle" maxlength="120" value="${escHtml(c.sponsorTitle || "")}" placeholder="Seclo 20 mg" />
            </label>
            <label class="field"><span>Caption</span>
              <input name="sponsorCaption" maxlength="200" value="${escHtml(c.sponsorCaption || "")}" />
            </label>
            <label class="field"><span>${escHtml(t.target)}</span>
              <select name="sponsorTargetMode" id="spotlight-target-mode">
                <option value="all" ${spotMode === "all" ? "selected" : ""}>${escHtml(t.targetAll)}</option>
                <option value="selected" ${spotMode === "selected" ? "selected" : ""}>${escHtml(t.targetSelected)}</option>
              </select>
            </label>
          </div>
          ${spotlightImageFieldHtml(t, c.sponsorImageUrl || "")}
          <div id="spotlight-doctors" class="bind-doctors" style="${spotMode === "selected" ? "" : "display:none"}">
            <span class="field-label">${escHtml(t.doctors || "Doctors who see the ad")}</span>
            <p class="bind-rule-count" id="spotlight-doctor-count"></p>
            <p class="muted small bind-doctors-hint">${escHtml(pickCopy.searchHint)}</p>
            ${doctorSearchPickHtml("sponsorDoctorIds", t.noDoctors, pickCopy)}
          </div>
        </div>
        <footer class="bind-footer bind-footer-inpanel">
          <span id="pharma-spotlight-msg" class="muted small">${escHtml(
            t.spotlightAutoSaveHint || "Spotlight changes save automatically for the selected doctors."
          )}</span>
        </footer>
      </div>
    </form>`;

  const form = document.getElementById("pharma-bind-form");
  const rulesHost = document.getElementById("pharma-bind-rules");
  const catalogInfoBtn = document.getElementById("pharma-catalog-info");
  const catalogInfoPop = document.getElementById("pharma-catalog-hint");
  catalogInfoBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = catalogInfoPop?.hidden;
    if (!catalogInfoPop) return;
    catalogInfoPop.hidden = !open;
    catalogInfoBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });
  catalogInfoPop?.addEventListener("click", (e) => e.stopPropagation());
  if (!renderPharmaBind._catalogInfoClose) {
    renderPharmaBind._catalogInfoClose = true;
    document.addEventListener("click", () => {
      const pop = document.getElementById("pharma-catalog-hint");
      const btn = document.getElementById("pharma-catalog-info");
      if (!pop || pop.hidden) return;
      pop.hidden = true;
      btn?.setAttribute("aria-expanded", "false");
    });
  }

  const selectedDocs = (ids) =>
    (ids || []).map((id) => doctorById.get(id) || { id, fullName: `Doctor ${String(id).slice(0, 8)}…` });

  const filterQuery = (id) =>
    String(document.getElementById(id)?.value || "")
      .trim()
      .toLowerCase();

  const assignedLabel = (mode, count) => {
    if (mode !== "selected") return t.assignedAll || "Assigned to all doctors";
    if (count === 1) return t.assignedOne || "Assigned to 1 doctor";
    return (t.assignedN || "Assigned to {n} doctors").replace("{n}", String(count));
  };

  const doctorNamesOn = (root) =>
    [...(root?.querySelectorAll(".doc-assigned-name") || [])].map((el) => String(el.textContent || "").trim());

  const knownDoctorHit = (q) =>
    [...doctorById.values()].some((d) =>
      String(d.fullName || d.email || d.phone || "")
        .toLowerCase()
        .includes(q)
    );

  const updateRuleCounts = () => {
    form.querySelectorAll(".bind-rule").forEach((card) => {
      const mode = card.querySelector("[data-rule-target]")?.value === "selected" ? "selected" : "all";
      const count = card.querySelectorAll(".doc-assigned-row").length;
      const el = card.querySelector("[data-rule-count]");
      if (el) el.textContent = assignedLabel(mode, count);
    });
  };

  const applyProductFilter = () => {
    const q = filterQuery("pharma-bind-filter");
    const cards = [...form.querySelectorAll(".bind-rule")];
    let shown = 0;
    cards.forEach((card, index) => {
      const combos = ruleCombos[index];
      const mode = card.querySelector("[data-rule-target]")?.value === "selected" ? "selected" : "all";
      const hay = [
        combos?.brand.value,
        combos?.generic.value,
        combos?.company.value,
        card.querySelector("[data-rule-target]")?.selectedOptions?.[0]?.textContent,
        assignedLabel(mode, card.querySelectorAll(".doc-assigned-row").length),
        ...doctorNamesOn(card),
      ]
        .join(" ")
        .toLowerCase();
      const match = !q || hay.includes(q) || (mode === "all" && knownDoctorHit(q));
      card.classList.toggle("is-filtered-out", !match);
      if (match) shown += 1;
    });
    const meta = document.getElementById("pharma-bind-filter-meta");
    if (meta) {
      meta.textContent = (t.filterProductsMeta || "{shown} of {total} products")
        .replace("{shown}", String(shown))
        .replace("{total}", String(cards.length));
    }
    const empty = document.getElementById("pharma-bind-filter-empty");
    if (empty) empty.hidden = shown > 0;
    updateRuleCounts();
  };

  const applySpotlightFilter = () => {
    const q = filterQuery("pharma-spotlight-filter");
    const body = spotFormSafe()?.querySelector(".bind-spotlight-body");
    const mode = document.getElementById("spotlight-target-mode")?.value === "selected" ? "selected" : "all";
    const doctorsHost = document.getElementById("spotlight-doctors");
    const doctorCount = doctorsHost?.querySelectorAll(".doc-assigned-row").length || 0;
    const countEl = document.getElementById("spotlight-doctor-count");
    if (countEl) countEl.textContent = assignedLabel(mode, doctorCount);
    const hay = [
      spotFormSafe()?.querySelector('input[name="sponsorTitle"]')?.value,
      spotFormSafe()?.querySelector('input[name="sponsorCaption"]')?.value,
      document.getElementById("spotlight-target-mode")?.selectedOptions?.[0]?.textContent,
      assignedLabel(mode, doctorCount),
      ...doctorNamesOn(doctorsHost),
    ]
      .join(" ")
      .toLowerCase();
    const match = !q || hay.includes(q) || (mode === "all" && knownDoctorHit(q));
    body?.classList.toggle("is-filtered-out", !match);
    const empty = document.getElementById("pharma-spotlight-filter-empty");
    if (empty) empty.hidden = match;
    const meta = document.getElementById("pharma-spotlight-filter-meta");
    if (meta) {
      meta.textContent = (t.filterSpotlightMeta || "{shown} of {total} spotlight · {doctors}")
        .replace("{shown}", match ? "1" : "0")
        .replace("{total}", "1")
        .replace("{doctors}", assignedLabel(mode, doctorCount));
    }
  };

  const spotFormSafe = () => document.getElementById("pharma-spotlight-form");

  const collectDraftFromDom = () => {
    const cards = [...form.querySelectorAll(".bind-rule")];
    if (!cards.length) {
      draftRules = [emptyRule()];
      return;
    }
    draftRules = cards.map((card, i) => {
      const combos = ruleCombos[i];
      const modeSel = card.querySelector("[data-rule-target]");
      const idInp = card.querySelector("[data-rule-id]");
      return {
        id: idInp?.value || "",
        brand: combos?.brand.value || "",
        generic: combos?.generic.value || "",
        company: combos?.company.value || "",
        targetMode: modeSel?.value === "selected" ? "selected" : "all",
        doctorIds: [...card.querySelectorAll(`input[name="doctorIds_${i}"]`)].map((inp) =>
          String(inp.value)
        ),
      };
    });
  };

  const rememberDocs = (docs) => {
    (docs || []).forEach((d) => {
      if (d?.id) doctorById.set(d.id, d);
    });
  };

  const mountRuleDoctorPicks = () => {
    form.querySelectorAll(".bind-rule").forEach((card, index) => {
      const host = card.querySelector("[data-rule-doctors]");
      if (!host) return;
      mountDoctorSearchPick(host, {
        selected: selectedDocs(draftRules[index]?.doctorIds || []),
        nameAttr: `doctorIds_${index}`,
        emptyMsg: t.noDoctors,
        onChange: (docs) => {
          rememberDocs(docs);
          applyProductFilter();
          scheduleBindSave();
        },
      });
    });
  };

  const mountRuleCombos = () => {
    ruleCombos = [];
    form.querySelectorAll(".bind-rule").forEach((card, index) => {
      const previewEl = card.querySelector("[data-rule-preview]");
      /** @type {{ value: string, setValue: Function, isPicked: Function }} */
      let brandCombo;
      /** @type {{ value: string, setValue: Function, isPicked: Function }} */
      let genericCombo;
      /** @type {{ value: string, setValue: Function, isPicked: Function }} */
      let companyCombo;

      const syncPreview = () => {
        if (!previewEl) return;
        const brand = brandCombo?.value || "Seclo";
        const q = genericCombo?.value || brand;
        previewEl.textContent = t.previewLine
          .replace("{q}", q)
          .replace("{brand}", brand);
      };

      brandCombo = mountFacetCombo({
        wrap: card.querySelector('[data-combo="brand"]'),
        field: "brand",
        // A chosen company lists only its own brands.
        getFilters: () => ({ company: companyCombo.value }),
        initial: draftRules[index]?.brand || "",
        onPick: async () => {
          genericCombo.setValue("");
          const card = brandCombo;
          const one = async (field, filters) => {
            const raw = await api(`/medicines/facets?${new URLSearchParams({ field, take: "2", ...filters })}`).catch(() => []);
            return Array.isArray(raw) && raw.length === 1 ? String(raw[0]) : "";
          };
          // Only one company or generic is possible: fill it in.
          const brand = brandCombo.value;
          if (!companyCombo.value) companyCombo.setValue(await one("company", { brand }));
          const company = companyCombo.value;
          const generic = await one("generic", { brand, ...(company ? { company } : {}) });
          if (card.value !== brand) return;
          if (!genericCombo.value) genericCombo.setValue(generic);
          syncPreview();
          applyProductFilter();
          scheduleBindSave();
        },
      });
      genericCombo = mountFacetCombo({
        wrap: card.querySelector('[data-combo="generic"]'),
        field: "generic",
        getFilters: () => ({ brand: brandCombo.value, company: companyCombo.value }),
        initial: draftRules[index]?.generic || "",
        onPick: () => {
          syncPreview();
          applyProductFilter();
          scheduleBindSave();
        },
      });
      companyCombo = mountFacetCombo({
        wrap: card.querySelector('[data-combo="company"]'),
        field: "company",
        getFilters: () => ({}),
        initial: draftRules[index]?.company || "",
        onPick: () => {
          // Another company's brand is not this sponsor's product.
          brandCombo.setValue("");
          genericCombo.setValue("");
          syncPreview();
          applyProductFilter();
          scheduleBindSave();
        },
      });
      ruleCombos.push({ brand: brandCombo, generic: genericCombo, company: companyCombo });
    });

    mountRuleDoctorPicks();
    form.querySelectorAll("[data-rule-target]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const doctorsEl = sel.closest(".bind-rule")?.querySelector("[data-rule-doctors]");
        if (doctorsEl) {
          doctorsEl.style.display = sel.value === "selected" ? "" : "none";
        }
        applyProductFilter();
        scheduleBindSave();
      });
    });
    form.querySelectorAll("[data-remove-rule]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (draftRules.length <= 1) return;
        collectDraftFromDom();
        const idx = Number(btn.closest(".bind-rule")?.dataset.ruleIndex);
        if (!Number.isFinite(idx)) return;
        draftRules.splice(idx, 1);
        if (!draftRules.length) draftRules = [emptyRule()];
        paintRules();
        scheduleBindSave();
      });
    });
  };

  const paintRules = () => {
    rulesHost.innerHTML = draftRules.map((r, i) => ruleCardHtml(r, i)).join("");
    mountRuleCombos();
    applyProductFilter();
  };

  /** Choose a manufacturer, tick its brands, and bind them all at once. */
  const mountSponsorPanel = () => {
    const box = form.querySelector(".bind-sponsor");
    const listEl = document.getElementById("sponsor-brand-list");
    const addBtn = document.getElementById("sponsor-add");
    const filterEl = document.getElementById("sponsor-brand-filter");
    const targetEl = document.getElementById("sponsor-target");
    const doctorsEl = document.getElementById("sponsor-doctors");
    const keyOf = (r) => `${r.brand}|${r.generic}`.toLowerCase();
    let products = [];
    let doctors = [];
    let loading = 0;
    const picked = new Set();

    const paint = () => {
      const q = filterEl.value.trim().toLowerCase();
      const company = combo.value.toLowerCase();
      collectDraftFromDom();
      const bound = new Set(draftRules.filter((r) => !r.company || r.company.toLowerCase() === company).map(keyOf));
      const rows = products.filter((p) => !q || keyOf(p).includes(q));
      listEl.innerHTML =
        rows
          .slice(0, 300)
          .map((p) => {
            const k = keyOf(p);
            const has = bound.has(k);
            return `<label class="${has ? "is-bound" : ""}"><input type="checkbox" value="${escHtml(k)}" ${has || picked.has(k) ? "checked" : ""} ${has ? "disabled" : ""} />
              <span><strong>${escHtml(p.brand)}</strong> <small>${escHtml(p.generic)}${has ? ` · ${escHtml(t.sponsorBound)}` : ""}</small></span></label>`;
          })
          .join("") || `<p class="muted small">${escHtml(t.filterProductsEmpty)}</p>`;
      document.getElementById("sponsor-count").textContent = t.filterProductsMeta.replace("{shown}", String(Math.min(rows.length, 300))).replace("{total}", String(products.length));
      addBtn.textContent = t.sponsorAdd.replace("{n}", String(picked.size));
      addBtn.disabled = picked.size === 0;
    };

    const combo = mountFacetCombo({
      wrap: box.querySelector('[data-combo="sponsor-company"]'),
      field: "company",
      getFilters: () => ({}),
      onPick: async (company) => {
        const id = ++loading;
        picked.clear();
        products = [];
        document.getElementById("sponsor-brands").hidden = false;
        paint();
        try {
          const rows = await api(`/medicines/company-products?${new URLSearchParams({ company })}`);
          if (id !== loading) return;
          products = rows;
          paint();
        } catch (err) {
          if (id === loading) listEl.textContent = err.message || "Could not load the brands";
        }
      },
    });
    mountDoctorSearchPick(doctorsEl, {
      selected: [],
      nameAttr: "sponsorBulkDoctorIds",
      emptyMsg: t.noDoctors,
      onChange: (docs) => {
        doctors = docs || [];
        rememberDocs(docs);
      },
    });
    targetEl.addEventListener("change", () => (doctorsEl.style.display = targetEl.value === "selected" ? "" : "none"));
    filterEl.addEventListener("input", paint);
    listEl.addEventListener("change", (e) => {
      if (e.target.checked) picked.add(e.target.value);
      else picked.delete(e.target.value);
      addBtn.textContent = t.sponsorAdd.replace("{n}", String(picked.size));
      addBtn.disabled = picked.size === 0;
    });
    addBtn.addEventListener("click", () => {
      const msg = bindMsg();
      const targetMode = targetEl.value === "selected" ? "selected" : "all";
      if (targetMode === "selected" && !doctors.length) {
        if (msg) msg.textContent = t.needDoctors || "Select at least one doctor, or choose All doctors.";
        return;
      }
      collectDraftFromDom();
      const kept = draftRules.filter((r) => r.brand || r.generic || r.company);
      const added = products
        .filter((p) => picked.has(keyOf(p)))
        .map((p) => ({ ...emptyRule(), brand: p.brand, generic: p.generic, company: combo.value, targetMode, doctorIds: targetMode === "selected" ? doctors.map((d) => d.id) : [] }));
      if (kept.length + added.length > 300) {
        if (msg) msg.textContent = t.sponsorTooMany;
        return;
      }
      draftRules = [...kept, ...added];
      picked.clear();
      paintRules();
      paint();
      scheduleBindSave();
    });
  };

  paintRules();
  mountSponsorPanel();
  document.getElementById("pharma-bind-filter")?.addEventListener("input", () => applyProductFilter());
  lastBindSaveKey = JSON.stringify({
    enabled: c.pharmaBindEnabled === true,
    rules: (c.pharmaBindRules || []).map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      brand: r.brand || "",
      generic: r.generic || "",
      company: r.company || "",
      targetMode: r.targetMode === "selected" ? "selected" : "all",
      doctorIds: [...(r.doctorIds || [])],
    })),
  });

  form.querySelector('input[name="pharmaBindEnabled"]')?.addEventListener("change", () => {
    scheduleBindSave();
  });

  document.getElementById("pharma-add-rule")?.addEventListener("click", () => {
    collectDraftFromDom();
    const filter = document.getElementById("pharma-bind-filter");
    if (filter) filter.value = "";
    draftRules.push(emptyRule());
    paintRules();
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void persistBinds();
  });

  const spotForm = document.getElementById("pharma-spotlight-form");
  let spotSaveTimer = 0;
  document.getElementById("pharma-spotlight-filter")?.addEventListener("input", () => applySpotlightFilter());
  spotForm.querySelector('input[name="sponsorTitle"]')?.addEventListener("input", () => applySpotlightFilter());
  spotForm.querySelector('input[name="sponsorCaption"]')?.addEventListener("input", () => applySpotlightFilter());
  const scheduleSpotlightSave = () => {
    window.clearTimeout(spotSaveTimer);
    spotSaveTimer = window.setTimeout(() => {
      saveSpotlightFields().catch((err) => {
        const out = msg();
        if (out) out.textContent = err.message || "Save failed";
      });
    }, 280);
  };
  spotForm.querySelector("#spotlight-target-mode").addEventListener("change", (e) => {
    document.getElementById("spotlight-doctors").style.display =
      e.target.value === "selected" ? "" : "none";
    applySpotlightFilter();
    scheduleSpotlightSave();
  });
  mountDoctorSearchPick(document.getElementById("spotlight-doctors"), {
    selected: selectedDocs(c.sponsorDoctorIds || []),
    nameAttr: "sponsorDoctorIds",
    emptyMsg: t.noDoctors,
    onChange: (docs) => {
      rememberDocs(docs);
      applySpotlightFilter();
      scheduleSpotlightSave();
    },
  });
  applySpotlightFilter();
  wireSpotlightImageField(spotForm, t);
  const fileInput = spotForm.querySelector('input[name="sponsorImageFile"]');
  const msg = () => document.getElementById("pharma-spotlight-msg");

  async function saveSpotlightFields(partial = {}) {
    const fd = new FormData(spotForm);
    const file = fileInput?.files?.[0];
    if (file) {
      const up = new FormData();
      up.append("file", file, file.name);
      const uploaded = await apiUpload("/org/controls/sponsor-image", up);
      fileInput.value = "";
      if (uploaded?.sponsorImageUrl) c.sponsorImageUrl = uploaded.sponsorImageUrl;
    }
    const enabled =
      typeof partial.sponsorEnabled === "boolean"
        ? partial.sponsorEnabled
        : fd.get("sponsorEnabled") === "on";
    const targetMode =
      String(fd.get("sponsorTargetMode") || "all") === "selected" ? "selected" : "all";
    const doctorIds = fd.getAll("sponsorDoctorIds").map(String);
    if (enabled && !c.sponsorImageUrl && !file) {
      throw new Error(t.imageRequired || "Upload a spotlight image before enabling.");
    }
    if (targetMode === "selected" && !doctorIds.length && partial.sponsorEnabled !== false) {
      throw new Error(t.needDoctors || "Select at least one doctor, or choose All doctors.");
    }
    await api("/org/controls", {
      method: "PUT",
      body: JSON.stringify({
        sponsorEnabled: enabled,
        sponsorTitle: String(fd.get("sponsorTitle") || "").trim(),
        sponsorCaption: String(fd.get("sponsorCaption") || "").trim(),
        sponsorEyebrow: c.sponsorEyebrow || "Partner product",
        sponsorLinkUrl: c.sponsorLinkUrl || "",
        sponsorTargetMode: targetMode,
        sponsorDoctorIds: doctorIds,
        ...partial,
      }),
    });
    c.sponsorEnabled = enabled;
    c.sponsorTargetMode = targetMode;
    c.sponsorDoctorIds = doctorIds;
  }

  // Toggle applies immediately — doctor web/desktop poll /org/public.
  spotForm.querySelector('input[name="sponsorEnabled"]')?.addEventListener("change", async (e) => {
    const box = e.target;
    const enabled = box.checked === true;
    const el = msg();
    try {
      if (el) el.textContent = enabled ? "Turning spotlight on…" : "Turning spotlight off…";
      await saveSpotlightFields({ sponsorEnabled: enabled });
      if (el) {
        el.textContent = enabled
          ? t.spotlightSavedLive || "Saved — selected doctors see the spotlight within a few seconds."
          : "Spotlight off — doctor desktop/web hide it within a few seconds.";
      }
    } catch (err) {
      box.checked = !enabled;
      if (el) el.textContent = err.message || "Could not update spotlight";
    }
  });

  spotForm.querySelector('input[name="sponsorTitle"]')?.addEventListener("input", scheduleSpotlightSave);
  spotForm.querySelector('input[name="sponsorCaption"]')?.addEventListener("input", scheduleSpotlightSave);
  fileInput?.addEventListener("change", () => {
    if (fileInput.files?.[0]) scheduleSpotlightSave();
  });

  spotForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const el = msg();
    try {
      await saveSpotlightFields();
      if (el) el.textContent = t.spotlightSavedLive || t.spotlightSaved;
    } catch (err) {
      if (el) el.textContent = err.message || "Save failed";
    }
  });
}


async function renderControls() {
  const el = document.getElementById("view-controls");
  if (!el) return;
  if (CLIENT_PACKAGE) {
    el.innerHTML = `<div class="bar"><h2>Super controls</h2></div>
      <p class="muted">Deferred past 31 Dec client package. Use <strong>Pharma bind</strong> for partner placement.</p>`;
    return;
  }
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `<div class="bar"><h2>Super controls</h2></div>
      <p class="error">Only SUPER_ADMIN can change org-wide colors, feature locks, and search blocklists.</p>`;
    return;
  }
  const t = controlsCopy(state.lang);
  const c = await api("/org/controls");
  const targetMode = c.sponsorTargetMode === "selected" ? "selected" : "all";
  const bannerVal = String(c.bannerMessage || "").replace(/"/g, "&quot;");
  const esc = (v) => String(v || "").replace(/"/g, "&quot;");
  const how = (text) =>
    `<p class="ctrl-how"><span class="ctrl-how-label">${t.howTitle}</span> ${text}</p>`;
  const flag = (name, checked, label) =>
    `<label class="ctrl-flag"><input name="${name}" type="checkbox" ${checked ? "checked" : ""} /><span>${label}</span></label>`;
  const df = t.doctorFeatures.flags;
  const op = t.clinicOps.flags;
  const pickCopy = {
    searchPh: t.pharma.searchPh || "Search doctors by name…",
    searchHint:
      t.pharma.searchHint ||
      "Type a name to find doctors. Assigned doctors stay in the dropdown — not the whole clinic list.",
    assignedNone: t.pharma.dropdownNone || "No doctors assigned",
    assignedOne: t.pharma.dropdownOne || "1 doctor assigned",
    assignedN: t.pharma.dropdownN || "{n} doctors assigned",
    removeDoctor: t.pharma.removeDoctor || "Remove doctor",
  };
  let sponsorSelected = [];
  try {
    sponsorSelected = await resolveDoctorsByIds(c.sponsorDoctorIds || []);
  } catch {
    sponsorSelected = (c.sponsorDoctorIds || []).map((id) => ({
      id,
      fullName: `Doctor ${String(id).slice(0, 8)}…`,
    }));
  }
  const doctorPicks = doctorSearchPickHtml("sponsorDoctorIds", t.pharma.noDoctors, pickCopy);

  el.innerHTML = `
    <div class="controls-page">
      <header class="controls-head">
        <div>
          <h2>${t.title}</h2>
          <p class="muted small">${t.subtitle}</p>
        </div>
        <div class="controls-related">
          <span class="muted small">${t.also}</span>
          <button type="button" class="secondary ctrl-jump" data-jump="users">${t.usersLock}</button>
          <button type="button" class="secondary ctrl-jump" data-jump="medicines">${t.drugLock}</button>
          <button type="button" class="secondary ctrl-jump" data-jump="chambers">${t.chambers}</button>
        </div>
      </header>

      <aside class="ctrl-overall-how">${how(t.overallHow)}</aside>

      <form id="org-controls" class="controls-form">
        <div class="controls-grid">
          <section class="ctrl-section">
            <header class="ctrl-section-head">
              <h3>${t.appearance.title}</h3>
              <p>${t.appearance.blurb}</p>
            </header>
            ${how(t.appearance.how)}
            <div class="ctrl-colors">
              <label class="ctrl-color">
                <span>Brand</span>
                <input name="brandColor" type="color" value="${c.brandColor}" />
                <em class="swatch" style="background:${c.brandColor}"></em>
              </label>
              <label class="ctrl-color">
                <span>Soft</span>
                <input name="brandSoft" type="color" value="${c.brandSoft}" />
                <em class="swatch" style="background:${c.brandSoft};border:1px solid #cfd8d4"></em>
              </label>
              <label class="ctrl-color">
                <span>Hover</span>
                <input name="brandHover" type="color" value="${c.brandHover}" />
                <em class="swatch" style="background:${c.brandHover}"></em>
              </label>
            </div>
            <p class="muted small" style="margin:8px 0 0">
              <button type="button" class="ghost" id="reset-brand-colors">Restore default colors</button>
              (#0b5f4b / #e4f3ee / #147a61)
            </p>
          </section>

          <section class="ctrl-section">
            <header class="ctrl-section-head">
              <h3>${t.clinicStatus.title}</h3>
              <p>${t.clinicStatus.blurb}</p>
            </header>
            ${how(t.clinicStatus.how)}
            <div class="ctrl-body">
              ${flag("maintenanceMode", c.maintenanceMode, t.clinicStatus.maintenance)}
              <div class="ctrl-fields-2 is-narrow-end">
                <label class="field"><span>${t.clinicStatus.banner}</span>
                  <input name="bannerMessage" maxlength="240" value="${bannerVal}" placeholder="${esc(t.clinicStatus.bannerPh)}" />
                </label>
                <label class="field"><span>${t.clinicStatus.maxRx}</span>
                  <input name="maxRxLines" type="number" min="1" max="40" value="${c.maxRxLines || 20}" />
                </label>
              </div>
            </div>
          </section>

          <section class="ctrl-section ctrl-span-2">
            <header class="ctrl-section-head">
              <h3>${t.pharma.title}</h3>
              <p>${t.pharma.blurb}</p>
            </header>
            ${how(t.pharma.how)}
            <div class="ctrl-body ctrl-body-scroll">
              <label class="ctrl-flag"><input name="sponsorEnabled" type="checkbox" ${c.sponsorEnabled ? "checked" : ""} /><span>${t.pharma.enable}</span></label>
              <div class="ctrl-fields-3">
                <label class="field"><span>${t.pharma.eyebrow}</span>
                  <input name="sponsorEyebrow" maxlength="80" value="${esc(c.sponsorEyebrow || "Partner product")}" placeholder="Partner product" />
                </label>
                <label class="field"><span>${t.pharma.productTitle}</span>
                  <input name="sponsorTitle" maxlength="120" value="${esc(c.sponsorTitle)}" placeholder="Napa 500 mg" />
                </label>
                <label class="field"><span>${t.pharma.caption}</span>
                  <input name="sponsorCaption" maxlength="200" value="${esc(c.sponsorCaption)}" placeholder="Short supporting line" />
                </label>
              </div>
              ${spotlightImageFieldHtml(t.pharma, c.sponsorImageUrl || "")}
              <div class="ctrl-fields-2">
                <label class="field"><span>${t.pharma.linkUrl}</span>
                  <input name="sponsorLinkUrl" maxlength="500" value="${esc(c.sponsorLinkUrl)}" placeholder="${esc(t.pharma.linkUrlPh || "Optional — opens when doctor taps the ad")}" />
                </label>
              </div>
              <p class="muted small">${escHtml(t.pharma.bindNote || "")}</p>
              <div class="ctrl-fields-2">
                <label class="field"><span>${t.pharma.target}</span>
                  <select name="sponsorTargetMode" id="sponsor-target-mode">
                    <option value="all" ${targetMode === "all" ? "selected" : ""}>${t.pharma.targetAll}</option>
                    <option value="selected" ${targetMode === "selected" ? "selected" : ""}>${t.pharma.targetSelected}</option>
                  </select>
                </label>
              </div>
              <div class="sponsor-bind" id="sponsor-bind" style="${targetMode === "selected" ? "" : "display:none"}">
                <span class="field-label">${t.pharma.doctors}</span>
                <p class="muted small">${t.pharma.doctorsHint}</p>
                ${doctorPicks}
              </div>
            </div>
          </section>

          <section class="ctrl-section">
            <header class="ctrl-section-head">
              <h3>${t.doctorFeatures.title}</h3>
              <p>${t.doctorFeatures.blurb}</p>
            </header>
            ${how(t.doctorFeatures.how)}
            <div class="ctrl-flags">
              ${flag("helperEnabled", c.helperEnabled, df.helperEnabled)}
              ${flag("helperDiagnoseEnabled", c.helperDiagnoseEnabled, df.helperDiagnoseEnabled)}
              ${flag("libraryEnabled", c.libraryEnabled, df.libraryEnabled)}
              ${flag("dictationEnabled", c.dictationEnabled, df.dictationEnabled)}
              ${flag("anatomy3dEnabled", c.anatomy3dEnabled, df.anatomy3dEnabled)}
              ${flag("medicineSearchEnabled", c.medicineSearchEnabled, df.medicineSearchEnabled)}
              ${flag("prescriptionSignEnabled", c.prescriptionSignEnabled, df.prescriptionSignEnabled)}
              ${flag("printEnabled", c.printEnabled, df.printEnabled)}
              ${flag("shareEnabled", c.shareEnabled, df.shareEnabled)}
            </div>
          </section>

          <section class="ctrl-section">
            <header class="ctrl-section-head">
              <h3>${t.clinicOps.title}</h3>
              <p>${t.clinicOps.blurb}</p>
            </header>
            ${how(t.clinicOps.how)}
            <div class="ctrl-flags">
              ${flag("patientRegisterEnabled", c.patientRegisterEnabled, op.patientRegisterEnabled)}
              ${flag("queueEnabled", c.queueEnabled, op.queueEnabled)}
              ${flag("syncPushEnabled", c.syncPushEnabled, op.syncPushEnabled)}
            </div>
            <div class="ctrl-body" style="margin-top:10px">
              <label class="field"><span>${t.clinicOps.blocklist}</span>
                <input name="blockTerms" value="${(c.searchBlocklist || []).join(", ").replace(/"/g, "&quot;")}" placeholder="${esc(t.clinicOps.blocklistPh)}" />
              </label>
              <p class="muted small" style="margin:4px 0 0">${t.clinicOps.blocklistHint}</p>
            </div>
          </section>
        </div>

        <footer class="controls-save">
          <button type="submit">${t.save}</button>
          <span id="controls-msg" class="muted small"></span>
        </footer>
      </form>
    </div>`;

  const form = document.getElementById("org-controls");
  const syncSwatches = () => {
    form.querySelectorAll(".ctrl-color").forEach((wrap) => {
      const inp = wrap.querySelector('input[type="color"]');
      const sw = wrap.querySelector(".swatch");
      if (inp && sw) sw.style.background = inp.value;
    });
  };
  form.querySelectorAll('input[type="color"]').forEach((inp) =>
    inp.addEventListener("input", syncSwatches)
  );
  form.querySelector("#reset-brand-colors")?.addEventListener("click", () => {
    const defaults = {
      brandColor: "#0b5f4b",
      brandSoft: "#e4f3ee",
      brandHover: "#147a61",
    };
    for (const [name, value] of Object.entries(defaults)) {
      const inp = form.querySelector(`input[name="${name}"]`);
      if (inp) inp.value = value;
    }
    syncSwatches();
  });

  const targetSelect = form.querySelector("#sponsor-target-mode");
  const bindBox = form.querySelector("#sponsor-bind");
  if (targetSelect && bindBox) {
    targetSelect.addEventListener("change", () => {
      bindBox.style.display = targetSelect.value === "selected" ? "" : "none";
    });
  }
  mountDoctorSearchPick(bindBox || form, {
    selected: sponsorSelected,
    nameAttr: "sponsorDoctorIds",
    emptyMsg: t.pharma.noDoctors,
  });

  el.querySelectorAll(".ctrl-jump").forEach((btn) => {
    btn.addEventListener("click", () => {
      const nav = document.querySelector(`aside .nav[data-view="${btn.dataset.jump}"]`);
      if (nav) nav.click();
    });
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const terms = String(fd.get("blockTerms") || "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const maxRxLines = Math.min(40, Math.max(1, Number(fd.get("maxRxLines")) || 20));
    const msg = document.getElementById("controls-msg");
    try {
      await api("/org/controls", {
        method: "PUT",
        body: JSON.stringify({
          brandColor: fd.get("brandColor"),
          brandSoft: fd.get("brandSoft"),
          brandHover: fd.get("brandHover"),
          helperEnabled: fd.get("helperEnabled") === "on",
          helperDiagnoseEnabled: fd.get("helperDiagnoseEnabled") === "on",
          libraryEnabled: fd.get("libraryEnabled") === "on",
          dictationEnabled: fd.get("dictationEnabled") === "on",
          anatomy3dEnabled: fd.get("anatomy3dEnabled") === "on",
          medicineSearchEnabled: fd.get("medicineSearchEnabled") === "on",
          prescriptionSignEnabled: fd.get("prescriptionSignEnabled") === "on",
          printEnabled: fd.get("printEnabled") === "on",
          shareEnabled: fd.get("shareEnabled") === "on",
          patientRegisterEnabled: fd.get("patientRegisterEnabled") === "on",
          queueEnabled: fd.get("queueEnabled") === "on",
          syncPushEnabled: fd.get("syncPushEnabled") === "on",
          maintenanceMode: fd.get("maintenanceMode") === "on",
          bannerMessage: String(fd.get("bannerMessage") || "").trim(),
          maxRxLines,
          sponsorEnabled: fd.get("sponsorEnabled") === "on",
          sponsorEyebrow: String(fd.get("sponsorEyebrow") || "").trim(),
          sponsorTitle: String(fd.get("sponsorTitle") || "").trim(),
          sponsorCaption: String(fd.get("sponsorCaption") || "").trim(),
          sponsorLinkUrl: String(fd.get("sponsorLinkUrl") || "").trim(),
          sponsorTargetMode: String(fd.get("sponsorTargetMode") || "all") === "selected" ? "selected" : "all",
          sponsorDoctorIds: fd.getAll("sponsorDoctorIds").map(String),
          searchBlocklist: { terms },
        }),
      });
      msg.textContent = controlsCopy(state.lang).saved;
      await renderControls();
    } catch (err) {
      msg.textContent = err.message || "Save failed";
    }
  });

  const orgForm = document.getElementById("org-controls");
  wireSpotlightImageField(orgForm, t.pharma);
  const ctrlFile = orgForm?.querySelector('input[name="sponsorImageFile"]');
  // Upload image before other control fields when a file is chosen.
  orgForm?.addEventListener(
    "submit",
    async (e) => {
      const file = ctrlFile?.files?.[0];
      if (!file) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const msg = document.getElementById("controls-msg");
      try {
        const up = new FormData();
        up.append("file", file, file.name);
        await apiUpload("/org/controls/sponsor-image", up);
        // Re-dispatch after upload so the normal save handler runs without the file.
        ctrlFile.value = "";
        orgForm.requestSubmit();
      } catch (err) {
        if (msg) msg.textContent = err.message || "Image upload failed";
      }
    },
    true
  );
}

function dashRxRangeLabel(days) {
  return DASH_RX_RANGES.find((r) => r.days === days)?.label || "Today · আজ";
}

function dashRxWhen(rx) {
  const raw = rx.createdAt || rx.signedAt;
  return raw ? String(raw).slice(0, 19).replace("T", " ") : "—";
}

function dashPrescriptionsTable(prescriptions) {
  if (!prescriptions.length) {
    return `<p class="muted" style="padding:16px">No prescriptions in this date range. Complete the assistant → doctor clinic-day loop.</p>`;
  }
  return `<table>
      <thead><tr><th>Patient</th><th>Doctor</th><th>Diagnosis</th><th>Created</th><th>Verify</th></tr></thead>
      <tbody>
        ${prescriptions
          .map(
            (rx) => `<tr>
              <td>${escapeHtml(rx.patient?.name || "—")}</td>
              <td>${escapeHtml(rx.doctor?.fullName || "—")}</td>
              <td>${escapeHtml(rx.diagnosis || "—")}</td>
              <td class="muted small">${escapeHtml(dashRxWhen(rx))}</td>
              <td><code>${escapeHtml(rx.verifyCode || "—")}</code></td>
            </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
}

function bindDashboard(el) {
  const page = el.querySelector(".dash-page");
  const medCard = el.querySelector(".dash-kpi-med");
  const reveal = el.querySelector(".dash-med-reveal");
  const setMedOpen = (open) => page?.classList.toggle("is-med-open", open);
  let hideTimer = 0;
  const openMed = () => {
    window.clearTimeout(hideTimer);
    setMedOpen(true);
  };
  const scheduleHideMed = () => {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      if (medCard?.matches(":hover") || reveal?.matches(":hover")) return;
      if (document.activeElement === medCard) return;
      setMedOpen(false);
    }, 80);
  };
  medCard?.addEventListener("mouseenter", openMed);
  medCard?.addEventListener("focus", openMed);
  reveal?.addEventListener("mouseenter", openMed);
  medCard?.addEventListener("mouseleave", scheduleHideMed);
  reveal?.addEventListener("mouseleave", scheduleHideMed);
  medCard?.addEventListener("blur", scheduleHideMed);

  const filter = el.querySelector("#dash-rx-filter");
  filter?.querySelectorAll("[data-rx-days]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      dashboardUi.rxDays = Number(btn.dataset.rxDays) || 1;
      if (filter.open) filter.open = false;
      await refreshDashboardPrescriptions(el);
    });
  });
}

async function refreshDashboardPrescriptions(el) {
  const days = dashboardUi.rxDays;
  const label = el.querySelector("#dash-rx-range");
  const countEl = el.querySelector("#dash-rx-count");
  const scroll = el.querySelector("#dash-rx-scroll");
  el.querySelectorAll("[data-rx-days]").forEach((btn) => {
    btn.classList.toggle("is-active", Number(btn.dataset.rxDays) === days);
  });
  if (label) label.textContent = dashRxRangeLabel(days);
  if (scroll) scroll.innerHTML = `<p class="muted" style="padding:16px">Loading prescriptions…</p>`;
  try {
    const prescriptions = await api(`/prescriptions?days=${days}&take=2000`);
    const rows = Array.isArray(prescriptions) ? prescriptions : [];
    if (countEl) countEl.textContent = `${rows.length} prescription${rows.length === 1 ? "" : "s"}`;
    if (scroll) scroll.innerHTML = dashPrescriptionsTable(rows);
  } catch (err) {
    if (scroll) scroll.innerHTML = `<p class="error" style="padding:16px">${escHtml(err.message || "Could not load prescriptions")}</p>`;
  }
}

async function renderDashboard() {
  const el = document.getElementById("view-dashboard");
  const days = dashboardUi.rxDays;
  const [ops, medStats, prescriptions] = await Promise.all([
    api("/ops/summary").catch(() => null),
    api("/medicines/stats"),
    api(`/prescriptions?days=${days}&take=2000`).catch(() => []),
  ]);
  const systems = Array.isArray(medStats) ? medStats : [];
  const medTotal = systems.reduce((n, s) => n + (s._count?._all || 0), 0);
  const c = ops?.counts || {};
  const rxRows = Array.isArray(prescriptions) ? prescriptions : [];
  const showClinicStatus = !ops?.production;
  el.innerHTML = `
    <div class="dash-page">
      <div class="bar">
        <div>
          <h2>Dashboard</h2>
          <p class="dash-lede">Clinic overview for Super admin / Admin. Hover the Medicines card to see catalogue systems.</p>
        </div>
      </div>
      <div class="dash-kpis">
        <article class="dash-kpi">
          <div class="k">Active users · সক্রিয় ইউজার</div>
          <div class="v">${c.activeUsers ?? "—"}</div>
          <p class="hint">Accounts that can sign in now. Locked users are not counted.</p>
        </article>
        <article class="dash-kpi">
          <div class="k">Chambers · চেম্বার</div>
          <div class="v">${c.chambers ?? "—"}</div>
          <p class="hint">Registered chamber locations where doctors see patients.</p>
        </article>
        <article class="dash-kpi dash-kpi-med" tabindex="0" aria-describedby="dash-med-reveal">
          <div class="k">Medicines · ওষুধ</div>
          <div class="v">${c.medicines ?? medTotal}</div>
          <p class="hint">Catalogue size. Hover this card to open medicine-system cards.</p>
        </article>
        <article class="dash-kpi">
          <div class="k">Signed today · আজ সাইন</div>
          <div class="v">${c.signedRxToday ?? "—"}</div>
          <p class="hint">Prescriptions signed on this clinic day.</p>
        </article>
        <article class="dash-kpi">
          <div class="k">Open conflicts · খোলা Conflict</div>
          <div class="v">${c.openConflicts ?? "—"}</div>
          <p class="hint">Sync-এ local ও cloud কপি আলাদা হয়ে গেলে এখানে count ওঠে। Sync conflicts পেজে Keep local / Use cloud দিয়ে resolve করুন। Unresolved sync mismatches waiting for an admin decision.</p>
        </article>
        ${ops?.failedMessages ? `<article class="dash-kpi">
          <div class="k">Unsent messages · না-পাঠানো মেসেজ</div>
          <div class="v">${ops.failedMessages.count}</div>
          <p class="hint">${ops.failedMessages.latest[0] ? `Shared prescriptions that failed after several tries. Latest (${escHtml(ops.failedMessages.latest[0].channel)}): ${escHtml(ops.failedMessages.latest[0].reason)}` : "Shared prescriptions that could not be sent after several tries."}</p>
        </article>` : ""}
      </div>
      <div class="dash-med-reveal" id="dash-med-reveal">
        ${
          systems.length
            ? systems
                .map(
                  (s) => `<article class="dash-med-card">
                    <div class="k">${escapeHtml(s.system || "Unknown")}</div>
                    <div class="v">${s._count?._all ?? 0}</div>
                    <p class="hint muted small">Medicine system · ওষুধের ধরন</p>
                  </article>`
                )
                .join("")
            : `<article class="dash-med-card"><div class="k">Medicine systems</div><p class="hint">No catalogue breakdown yet.</p></article>`
        }
        <article class="dash-med-card">
          <div class="k">Search ranking</div>
          <p class="hint">SUPER_ADMIN sets Drug KB ranking. This dashboard only shows catalogue counts.</p>
        </article>
      </div>
      ${
        showClinicStatus
          ? `<div class="card dash-status">
        <h3>Clinic status · ক্লিনিক স্ট্যাটাস</h3>
        <div class="dash-status-grid">
          ${clinicStatusRows(ops)
            .map(
              (row) => `<div class="dash-status-item">
                <strong>${escapeHtml(row.k)}</strong>
                <p>${escapeHtml(row.en)}</p>
                <p class="muted">${escapeHtml(row.bn)}</p>
              </div>`
            )
            .join("")}
        </div>
      </div>`
          : ""
      }
      <div class="card dash-rx">
        <div class="dash-rx-head">
          <div>
            <h3>Recent prescriptions · সাম্প্রতিক প্রেসক্রিপশন</h3>
            <p class="muted small" style="margin:6px 0 0">Default list is every prescription created today. Scroll the table for the full day. Filter opens 3 / 7 / 15 days and 1 month.</p>
          </div>
          <div>
            <details class="dash-rx-filter" id="dash-rx-filter">
              <summary>Filter</summary>
              <div class="dash-rx-menu">
                ${DASH_RX_RANGES.map(
                  (r) =>
                    `<button type="button" data-rx-days="${r.days}" class="${r.days === days ? "is-active" : ""}">${escapeHtml(r.label)}</button>`
                ).join("")}
              </div>
            </details>
            <p class="muted small" style="margin:8px 0 0;text-align:right"><span id="dash-rx-range">${escapeHtml(dashRxRangeLabel(days))}</span> · <span id="dash-rx-count">${rxRows.length} prescription${rxRows.length === 1 ? "" : "s"}</span></p>
          </div>
        </div>
        <div class="dash-rx-scroll" id="dash-rx-scroll">${dashPrescriptionsTable(rxRows)}</div>
      </div>
    </div>`;
  bindDashboard(el);
}

async function renderUsers() {
  const el = document.getElementById("view-users");
  const canSuper = state.user.role === "SUPER_ADMIN";
  const clinicAdmin = state.user.role === "ADMIN" && Boolean(state.user.clinicId);
  const params = new URLSearchParams({
    page: String(usersUi.page),
    take: String(usersUi.take),
    status: usersUi.status || "all",
  });
  if (usersUi.q) params.set("q", usersUi.q);
  if (usersUi.role) params.set("role", usersUi.role);

  let page;
  try {
    page = asPage(await api(`/users?${params}`), usersUi.take);
  } catch (err) {
    el.innerHTML = `<div class="bar"><h2>Users</h2></div><p class="error">${escHtml(err.message)}</p>`;
    return;
  }
  usersUi.page = page.page;
  const users = page.items;
  const roleOpts = [
    canSuper ? ["SUPER_ADMIN", "Super admin"] : null,
    clinicAdmin ? null : ["ADMIN", "Admin"],
    ["DOCTOR", "Doctor"],
    ["ASSISTANT", "Assistant"],
    clinicAdmin ? null : ["PATIENT", "Patient"],
    clinicAdmin ? null : ["PHARMACIST", "Pharmacist"],
  ].filter(Boolean);

  el.innerHTML = `
    <div class="bar">
      <h2>Users</h2>
      <p class="muted small">Search, filter, and page through large directories. Chamber assignment uses search — never dump all chambers.</p>
    </div>

    <form id="create-user" class="card form-stack">
      <div class="panel-head">
        <h3>Create user</h3>
        <p class="muted small">Required: name + role. Email or phone recommended for login.</p>
      </div>
      <div class="form-grid form-grid-4">
        <label><span>Name</span><input name="fullName" required autocomplete="name" /></label>
        <label><span>Email</span><input name="email" type="email" autocomplete="off" /></label>
        <label><span>Phone</span><input name="phone" inputmode="tel" autocomplete="off" /></label>
        <label><span>Password</span><input name="password" type="password" minlength="6" autocomplete="new-password" /></label>
        <label><span>Role</span>
          <select name="role" id="create-user-role">
            ${roleOpts
              .map(
                ([v, label]) =>
                  `<option value="${v}" ${v === "DOCTOR" ? "selected" : ""}>${label}</option>`
              )
              .join("")}
          </select>
        </label>
      </div>
      <div id="create-chamber-wrap" class="field">
        <span class="field-label">Chambers</span>
        ${chamberPickerHtml("create")}
      </div>
      <div class="panel-actions">
        <button type="submit" class="btn-primary" id="create-user-submit">Create user</button>
        <span class="muted small">Doctors and assistants must have at least one chamber.</span>
      </div>
    </form>

    <div class="card list-panel">
      <div class="panel-head">
        <h3>Directory</h3>
        <p class="muted small">Lock blocks login/OTP (soft — Unlock later). Change password sets a new login password. Doctors manage assistants the same way under Assistants.</p>
      </div>
      <form id="users-filter" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escHtml(usersUi.q)}" placeholder="Name, email, phone, BMDC…" />
        </label>
        <label><span>Role</span>
          <select name="role">
            <option value="">All roles</option>
            ${roleOpts
              .map(
                ([v, label]) =>
                  `<option value="${v}" ${usersUi.role === v ? "selected" : ""}>${label}</option>`
              )
              .join("")}
          </select>
        </label>
        <label><span>Status</span>
          <select name="status">
            <option value="all" ${usersUi.status === "all" ? "selected" : ""}>All</option>
            <option value="active" ${usersUi.status === "active" ? "selected" : ""}>Active</option>
            <option value="locked" ${usersUi.status === "locked" ? "selected" : ""}>Locked</option>
          </select>
        </label>
        <label><span>Page size</span>
          <select name="take">
            ${[25, 50, 100]
              .map(
                (n) =>
                  `<option value="${n}" ${usersUi.take === n ? "selected" : ""}>${n}</option>`
              )
              .join("")}
          </select>
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="submit">Apply</button>
          <button type="button" class="secondary" id="users-filter-reset">Reset</button>
        </div>
      </form>
      ${pagerHtml({ ...page, idPrefix: "users-top" })}
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Chambers</th>
              <th>Email / Phone</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              users.length
                ? users
                    .map((u) => {
                      const chamberList = u.chambers || [];
                      const names =
                        chamberList.length > 3
                          ? `${chamberList
                              .slice(0, 3)
                              .map((c) => c.name)
                              .join(", ")} +${chamberList.length - 3}`
                          : chamberList.map((c) => c.name).join(", ") || "—";
                      const self = u.id === state.user.id;
                      const chamberPayload = escHtml(
                        JSON.stringify(chamberList.map((c) => ({ id: c.id, name: c.name })))
                      );
                      return `<tr data-user="${escHtml(u.id)}" class="${u.isActive ? "" : "is-locked-row"}">
              <td>${escHtml(u.fullName)}${self ? ' <span class="muted small">(you)</span>' : ""}</td>
              <td><span class="badge">${escHtml(u.role)}</span></td>
              <td class="small" title="${escHtml(chamberList.map((c) => c.name).join(", "))}">${escHtml(names)}</td>
              <td>${escHtml(u.email || "—")}<br/><span class="muted small">${escHtml(u.phone || "")}</span></td>
              <td>${u.isActive ? '<span class="badge ok">Active</span>' : '<span class="badge bad">Locked</span>'}</td>
              <td class="row-actions">
                <button type="button" class="secondary" data-toggle="${escHtml(u.id)}" data-active="${u.isActive}" ${
                  self ? 'disabled title="You cannot lock your own account"' : ""
                }>${u.isActive ? "Lock (block login)" : "Unlock"}</button>
                <button type="button" class="secondary" data-password="${escHtml(u.id)}" data-name="${escHtml(
                  u.fullName
                )}" ${self ? 'disabled title="Use your own password reset flow"' : ""}>Change password</button>
                ${
                  u.role === "DOCTOR" || u.role === "ASSISTANT"
                    ? `<button type="button" class="secondary" data-assign="${escHtml(
                        u.id
                      )}" data-name="${escHtml(u.fullName)}" data-chambers="${chamberPayload}">Assign chambers</button>`
                    : ""
                }
              </td>
            </tr>`;
                    })
                    .join("")
                : `<tr><td colspan="6" class="muted">No users match this filter.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${pagerHtml({ ...page, idPrefix: "users-bottom" })}
    </div>
    <div id="assign-box" class="card assign-drawer" hidden></div>`;

  const createPick = mountChamberMultiSelect(
    el.querySelector('[data-chamber-pick="create"]'),
    []
  );
  const createWrap = document.getElementById("create-chamber-wrap");
  const roleSel = document.getElementById("create-user-role");
  const syncCreateChambers = () => {
    const needs = roleSel.value === "DOCTOR" || roleSel.value === "ASSISTANT";
    createWrap.hidden = !needs;
  };
  roleSel.addEventListener("change", syncCreateChambers);
  syncCreateChambers();

  document.getElementById("create-user").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const role = String(fd.get("role") || "");
    const chamberIds =
      role === "DOCTOR" || role === "ASSISTANT" ? createPick.getIds() : [];
    if ((role === "DOCTOR" || role === "ASSISTANT") && !chamberIds.length) {
      alert("Doctors and assistants must be assigned to at least one chamber.");
      return;
    }
    const btn = document.getElementById("create-user-submit");
    btn.disabled = true;
    try {
      await api("/users", {
        method: "POST",
        body: JSON.stringify({
          fullName: fd.get("fullName"),
          email: fd.get("email") || undefined,
          phone: fd.get("phone") || undefined,
          password: fd.get("password") || undefined,
          role,
          chamberIds,
        }),
      });
      e.target.reset();
      createPick.setSelected([]);
      roleSel.value = "DOCTOR";
      syncCreateChambers();
      usersUi.page = 1;
      await renderUsers();
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
    }
  });

  document.getElementById("users-filter").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    usersUi.q = String(fd.get("q") || "").trim();
    usersUi.role = String(fd.get("role") || "");
    usersUi.status = String(fd.get("status") || "all");
    usersUi.take = Number(fd.get("take") || 25) || 25;
    usersUi.page = 1;
    await renderUsers();
  });

  document.getElementById("users-filter-reset").addEventListener("click", async () => {
    usersUi.q = "";
    usersUi.role = "";
    usersUi.status = "all";
    usersUi.page = 1;
    usersUi.take = 25;
    await renderUsers();
  });

  el.querySelectorAll("[data-page-go]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = Number(btn.dataset.pageGo);
      if (!Number.isFinite(next) || next < 1) return;
      usersUi.page = next;
      await renderUsers();
    });
  });

  el.querySelectorAll("[data-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const locking = btn.dataset.active === "true";
      if (
        locking &&
        !window.confirm(
          "Lock (block) this account? They cannot sign in until unlocked. This does not delete the account."
        )
      ) {
        return;
      }
      await api(`/users/${btn.dataset.toggle}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !locking }),
      });
      await renderUsers();
    });
  });

  el.querySelectorAll("[data-password]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const name = btn.dataset.name || "user";
      const pwd = window.prompt(`New password for ${name} (min 6 characters)`);
      if (pwd == null) return;
      const trimmed = String(pwd).trim();
      if (trimmed.length < 6) {
        alert("Password must be at least 6 characters.");
        return;
      }
      const again = window.prompt("Confirm new password");
      if (again == null) return;
      if (String(again).trim() !== trimmed) {
        alert("Passwords do not match.");
        return;
      }
      try {
        await api(`/users/${btn.dataset.password}`, {
          method: "PATCH",
          body: JSON.stringify({ password: trimmed }),
        });
        alert("Password updated.");
      } catch (err) {
        alert(err.message);
      }
    });
  });

  el.querySelectorAll("[data-assign]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const box = document.getElementById("assign-box");
      let selected = [];
      try {
        selected = JSON.parse(btn.dataset.chambers || "[]");
      } catch {
        selected = [];
      }
      box.hidden = false;
      box.innerHTML = `
        <div class="panel-head">
          <h3>Assign chambers — ${escHtml(btn.dataset.name || "")}</h3>
          <p class="muted small">Search to add or remove chambers. Save replaces the full assignment.</p>
        </div>
        ${chamberPickerHtml("assign")}
        <div class="panel-actions" style="margin-top:14px">
          <button type="button" id="save-assign">Save assignment</button>
          <button type="button" class="secondary" id="cancel-assign">Cancel</button>
        </div>`;
      box.scrollIntoView({ behavior: "smooth", block: "nearest" });
      const assignPick = mountChamberMultiSelect(
        box.querySelector('[data-chamber-pick="assign"]'),
        selected
      );
      document.getElementById("cancel-assign").onclick = () => {
        box.hidden = true;
        box.innerHTML = "";
      };
      document.getElementById("save-assign").onclick = async () => {
        const saveBtn = document.getElementById("save-assign");
        saveBtn.disabled = true;
        try {
          const chamberIds = assignPick.getIds();
          if (!chamberIds.length) {
            alert("Doctors and assistants must keep at least one chamber.");
            saveBtn.disabled = false;
            return;
          }
          await api(`/users/${btn.dataset.assign}`, {
            method: "PATCH",
            body: JSON.stringify({ chamberIds }),
          });
          await renderUsers();
        } catch (err) {
          alert(err.message);
          saveBtn.disabled = false;
        }
      };
    });
  });
}

async function renderChambers() {
  const el = document.getElementById("view-chambers");
  const listParams = new URLSearchParams({
    page: String(chambersUi.page),
    take: String(chambersUi.take),
  });
  if (chambersUi.q) listParams.set("q", chambersUi.q);

  const [pageRaw, notify] = await Promise.all([
    api(`/chambers?${listParams}`),
    api("/notify/status").catch(() => null),
  ]);
  const page = asPage(pageRaw, chambersUi.take);
  chambersUi.page = page.page;
  const chambers = page.items;

  el.innerHTML = `
    <div class="bar">
      <h2>Chambers</h2>
      <p class="muted small">Paged directory — search by name, address, or phone.</p>
    </div>
    ${
      notify
        ? `<p class="muted">${escHtml(plainMessagingStatus(notify))}</p>`
        : ""
    }
    <p class="muted">If a doctor’s phone is online and they allow location, the app can switch to the nearest chamber for them. Fill in the map location and how far away still counts as “this chamber”.</p>
    <form id="create-chamber" class="card form-stack">
      <div class="panel-head">
        <h3>Add chamber</h3>
        <p class="muted small">Name is required. Map location is optional — add it when you want automatic chamber switching.</p>
      </div>
      <div class="form-grid form-grid-4">
        <label><span>Name</span><input name="name" required /></label>
        <label><span>Address</span><input name="address" /></label>
        <label><span>Visit fee (BDT)</span><input name="feeBdt" type="number" /></label>
        <label><span>Prescription pad color</span><input name="padAccent" type="color" value="#0b5f4b" /></label>
        <label><span>Paper size</span>
          <select name="paperDefault">
            <option value="a5">A5 (smaller)</option>
            <option value="a4">A4 (full page)</option>
          </select>
        </label>
        <label><span>Logo link (optional)</span><input name="logoUrl" placeholder="Paste a web link to the logo" /></label>
        <label><span>Map location · north/south</span><input name="latitude" type="number" step="any" placeholder="e.g. 23.7461" /></label>
        <label><span>Map location · east/west</span><input name="longitude" type="number" step="any" placeholder="e.g. 90.3742" /></label>
        <label><span>Nearby distance (meters)</span><input name="geoRadiusM" type="number" min="100" max="50000" placeholder="2000" title="How far from the pin still counts as this chamber" /></label>
      </div>
      <div class="panel-actions">
        <button type="submit" class="btn-primary">Add chamber</button>
      </div>
    </form>

    <div class="card list-panel">
      <form id="chambers-filter" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escHtml(chambersUi.q)}" placeholder="Name, address, phone…" />
        </label>
        <label><span>Page size</span>
          <select name="take">
            ${[25, 50, 100]
              .map(
                (n) =>
                  `<option value="${n}" ${chambersUi.take === n ? "selected" : ""}>${n}</option>`
              )
              .join("")}
          </select>
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="submit">Apply</button>
          <button type="button" class="secondary" id="chambers-filter-reset">Reset</button>
        </div>
      </form>
      ${pagerHtml({ ...page, idPrefix: "chambers-top" })}
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Name</th><th>Address</th><th>Map location</th><th>Fee</th><th>Pad</th><th>Active</th><th></th></tr></thead>
          <tbody>
            ${
              chambers.length
                ? chambers
                    .map(
                      (c) => `<tr data-id="${escHtml(c.id)}">
              <td>${escHtml(c.name)}</td>
              <td>${escHtml(c.address || "—")}</td>
              <td>${
                c.latitude != null && c.longitude != null
                  ? `${Number(c.latitude).toFixed(4)}, ${Number(c.longitude).toFixed(4)} · ${c.geoRadiusM ?? 2000}m`
                  : "—"
              }</td>
              <td>${c.feeBdt ?? "—"}</td>
              <td>
                <span style="display:inline-block;width:12px;height:12px;border-radius:2px;background:${escHtml(
                  c.padAccent || "#0b5f4b"
                )};vertical-align:middle"></span>
                ${escHtml(c.paperDefault || "a5")}${c.logoUrl ? " · logo" : ""}
              </td>
              <td>${c.isActive ? "yes" : "no"}</td>
              <td><div class="row-actions">
                <button type="button" class="edit-chamber secondary" data-id="${escHtml(c.id)}">Edit pad &amp; map</button>
                <button type="button" class="print-chamber secondary" data-id="${escHtml(c.id)}">Print profile</button>
              </div></td>
            </tr>`
                    )
                    .join("")
                : `<tr><td colspan="7" class="muted">No chambers match this search.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${pagerHtml({ ...page, idPrefix: "chambers-bottom" })}
    </div>
    <div id="chamber-edit" class="card" hidden style="margin-top:12px"></div>
    <div id="chamber-print" class="card" hidden style="margin-top:12px"></div>`;

  document.getElementById("create-chamber").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const latRaw = String(fd.get("latitude") || "").trim();
    const lonRaw = String(fd.get("longitude") || "").trim();
    const radRaw = String(fd.get("geoRadiusM") || "").trim();
    await api("/chambers", {
      method: "POST",
      body: JSON.stringify({
        name: fd.get("name"),
        address: fd.get("address") || undefined,
        feeBdt: fd.get("feeBdt") ? Number(fd.get("feeBdt")) : undefined,
        padAccent: fd.get("padAccent") || undefined,
        paperDefault: fd.get("paperDefault") || "a5",
        logoUrl: fd.get("logoUrl") || undefined,
        latitude: latRaw ? Number(latRaw) : undefined,
        longitude: lonRaw ? Number(lonRaw) : undefined,
        geoRadiusM: radRaw ? Number(radRaw) : undefined,
      }),
    });
    chambersUi.page = 1;
    await renderChambers();
  });

  document.getElementById("chambers-filter").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    chambersUi.q = String(fd.get("q") || "").trim();
    chambersUi.take = Number(fd.get("take") || 25) || 25;
    chambersUi.page = 1;
    await renderChambers();
  });

  document.getElementById("chambers-filter-reset").addEventListener("click", async () => {
    chambersUi.q = "";
    chambersUi.page = 1;
    chambersUi.take = 25;
    await renderChambers();
  });

  el.querySelectorAll("[data-page-go]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = Number(btn.dataset.pageGo);
      if (!Number.isFinite(next) || next < 1) return;
      chambersUi.page = next;
      await renderChambers();
    });
  });

  el.querySelectorAll(".print-chamber").forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = chambers.find((x) => x.id === btn.dataset.id);
      if (c) void openChamberPrint({ api, escHtml }, document.getElementById("chamber-print"), c);
    });
  });

  el.querySelectorAll(".edit-chamber").forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = chambers.find((x) => x.id === btn.dataset.id);
      if (!c) return;
      const box = document.getElementById("chamber-edit");
      box.hidden = false;
      box.innerHTML = `
        <div class="panel-head">
          <h3>Pad &amp; map — ${escHtml(c.name)}</h3>
          <p class="muted small">Change the printed pad look and the map pin used for automatic chamber switching.</p>
        </div>
        <form id="patch-chamber" class="form-grid form-grid-4">
          <label><span>Pad color</span><input name="padAccent" type="color" value="${escHtml(
            c.padAccent || "#0b5f4b"
          )}" /></label>
          <label><span>Paper size</span>
            <select name="paperDefault">
              <option value="a5" ${(c.paperDefault || "a5") === "a5" ? "selected" : ""}>A5 (smaller)</option>
              <option value="a4" ${c.paperDefault === "a4" ? "selected" : ""}>A4 (full page)</option>
            </select>
          </label>
          <label class="span-2"><span>Logo link (optional)</span><input name="logoUrl" value="${escHtml(c.logoUrl || "")}" /></label>
          <label><span>Phone</span><input name="phone" value="${escHtml(c.phone || "")}" /></label>
          <label><span>Opening hours</span><input name="hours" value="${escHtml(c.hours || "")}" /></label>
          <label><span>Map location · north/south</span><input name="latitude" type="number" step="any" value="${c.latitude ?? ""}" /></label>
          <label><span>Map location · east/west</span><input name="longitude" type="number" step="any" value="${c.longitude ?? ""}" /></label>
          <label><span>Nearby distance (meters)</span><input name="geoRadiusM" type="number" min="100" max="50000" value="${
            c.geoRadiusM ?? 2000
          }" /></label>
          <div class="panel-actions form-grid-actions">
            <button type="submit" class="btn-primary">Save changes</button>
            <button type="button" class="secondary" id="cancel-chamber-edit">Cancel</button>
          </div>
        </form>`;
      document.getElementById("cancel-chamber-edit").onclick = () => {
        box.hidden = true;
        box.innerHTML = "";
      };
      document.getElementById("patch-chamber").addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const latRaw = String(fd.get("latitude") || "").trim();
        const lonRaw = String(fd.get("longitude") || "").trim();
        const radRaw = String(fd.get("geoRadiusM") || "").trim();
        await api(`/chambers/${c.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            padAccent: fd.get("padAccent") || undefined,
            paperDefault: fd.get("paperDefault") || "a5",
            logoUrl: String(fd.get("logoUrl") || ""),
            phone: fd.get("phone") || undefined,
            hours: fd.get("hours") || undefined,
            latitude: latRaw ? Number(latRaw) : null,
            longitude: lonRaw ? Number(lonRaw) : null,
            geoRadiusM: radRaw ? Number(radRaw) : null,
          }),
        });
        await renderChambers();
      });
    });
  });
}

async function renderMedicines(q, filter) {
  if (typeof q === "string") medicinesUi.q = q;
  if (typeof filter === "string") medicinesUi.filter = filter;
  const el = document.getElementById("view-medicines");
  const isSuper = state.user.role === "SUPER_ADMIN";
  const params = new URLSearchParams({
    page: String(medicinesUi.page),
    take: String(medicinesUi.take),
  });
  if (medicinesUi.q) params.set("q", medicinesUi.q);
  if (medicinesUi.filter === "active") params.set("active", "true");
  if (medicinesUi.filter === "locked") params.set("active", "false");

  let page;
  try {
    page = asPage(await api(`/medicines?${params}`), medicinesUi.take);
  } catch (err) {
    el.innerHTML = `<div class="bar"><h2>Medicine catalog</h2></div><p class="error">${escHtml(err.message)}</p>`;
    return;
  }
  medicinesUi.page = page.page;

  el.innerHTML = `
    <div class="bar">
      <h2>Medicine catalog</h2>
      <p class="muted small">${
        isSuper
          ? "Search, page, then set boost / order. Lock hides a product from doctor search."
          : "Browse the catalog. Only Super Admin can change ranking or locks."
      }</p>
    </div>
    <div class="card list-panel">
      <form id="med-search" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escHtml(medicinesUi.q)}" placeholder="Brand, generic, or company…" />
        </label>
        <label><span>Show</span>
          <select name="filter">
            <option value="all" ${medicinesUi.filter === "all" ? "selected" : ""}>All</option>
            <option value="active" ${medicinesUi.filter === "active" ? "selected" : ""}>Visible in search</option>
            <option value="locked" ${medicinesUi.filter === "locked" ? "selected" : ""}>Hidden from search</option>
          </select>
        </label>
        <label><span>Page size</span>
          <select name="take">
            ${[25, 50, 100]
              .map(
                (n) =>
                  `<option value="${n}" ${medicinesUi.take === n ? "selected" : ""}>${n}</option>`
              )
              .join("")}
          </select>
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="submit">Apply</button>
          <button type="button" class="secondary" id="med-filter-reset">Reset</button>
        </div>
      </form>
      ${
        isSuper
          ? `<div class="panel-actions" style="margin:0">
              <button type="button" id="dgda-sync" class="secondary">Scan official DGDA register</button>
              <button type="button" id="dgda-sync-pack" class="ghost">Sync local pack only</button>
              <span id="dgda-sync-msg" class="muted small">Pulls the public Allopathic CSV from the DGDA register (portal-linked). New DAR rows are added; boost / order / locks kept. Auto-runs daily on the API.</span>
            </div>`
          : ""
      }
      ${pagerHtml({ ...page, idPrefix: "med-top" })}
      <div class="table-wrap">
        <table class="data-table dense">
          <thead>
            <tr>
              <th>Brand</th>
              <th>Generic</th>
              <th>Strength</th>
              <th>Company</th>
              <th class="num">Boost</th>
              <th class="num">Order</th>
              <th>Search</th>
              ${isSuper ? "<th>Actions</th>" : ""}
            </tr>
          </thead>
          <tbody>
            ${
              page.items.length
                ? page.items
                    .map(
                      (m) => `<tr data-id="${escHtml(m.id)}" class="${m.isActive ? "" : "is-locked-row"}">
              <td><strong>${escHtml(m.brand)}</strong></td>
              <td class="small">${escHtml(m.generic)}</td>
              <td class="small nowrap">${escHtml(m.strength || "—")}</td>
              <td class="small">${escHtml(m.company || "—")}</td>
              <td class="num">${
                isSuper
                  ? `<input class="boost compact-num" type="number" min="0" value="${Number(m.boostScore) || 0}" />`
                  : Number(m.boostScore) || 0
              }</td>
              <td class="num">${
                isSuper
                  ? `<input class="rank compact-num" type="number" min="1" value="${Number(m.searchRank) || 1000}" />`
                  : Number(m.searchRank) || "—"
              }</td>
              <td>${m.isActive ? '<span class="badge ok">Visible</span>' : '<span class="badge bad">Hidden</span>'}</td>
              ${
                isSuper
                  ? `<td class="row-actions dense-actions">
                      <button type="button" class="save-rank secondary">Save</button>
                      <button type="button" class="toggle-lock secondary" data-active="${m.isActive}">${
                        m.isActive ? "Hide" : "Show"
                      }</button>
                    </td>`
                  : ""
              }
            </tr>`
                    )
                    .join("")
                : `<tr><td colspan="${isSuper ? 8 : 7}" class="muted">No medicines match this search.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${pagerHtml({ ...page, idPrefix: "med-bottom" })}
    </div>`;

  document.getElementById("med-search").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    medicinesUi.q = String(fd.get("q") || "").trim();
    medicinesUi.filter = String(fd.get("filter") || "all");
    medicinesUi.take = Number(fd.get("take") || 25) || 25;
    medicinesUi.page = 1;
    await renderMedicines();
  });

  document.getElementById("med-filter-reset").addEventListener("click", async () => {
    medicinesUi.q = "";
    medicinesUi.filter = "all";
    medicinesUi.page = 1;
    medicinesUi.take = 25;
    await renderMedicines();
  });

  el.querySelectorAll("[data-page-go]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = Number(btn.dataset.pageGo);
      if (!Number.isFinite(next) || next < 1) return;
      medicinesUi.page = next;
      await renderMedicines();
    });
  });

  if (isSuper) {
    const syncBtn = document.getElementById("dgda-sync");
    const syncPackBtn = document.getElementById("dgda-sync-pack");
    const syncMsg = document.getElementById("dgda-sync-msg");
    const runDgdaSync = async (source) => {
      const buttons = [syncBtn, syncPackBtn].filter(Boolean);
      buttons.forEach((b) => {
        b.disabled = true;
      });
      syncMsg.textContent =
        source === "pack"
          ? "Syncing local pack…"
          : "Downloading official DGDA CSV… can take 1–2 minutes.";
      try {
        const q = source === "pack" ? "?source=pack" : "?source=official";
        const res = await api(`/medicines/dgda-sync${q}`, { method: "POST" });
        const total = res.totalInSource ?? res.totalInFile ?? res.processed ?? "—";
        syncMsg.textContent = `Done (${res.source || source}) — ${res.created} new, ${res.updated} updated (${total} in source).`;
        await renderMedicines();
      } catch (err) {
        syncMsg.textContent = err.message || "Import failed";
      } finally {
        buttons.forEach((b) => {
          b.disabled = false;
        });
      }
    };
    syncBtn?.addEventListener("click", () => void runDgdaSync("official"));
    syncPackBtn?.addEventListener("click", () => void runDgdaSync("pack"));
    el.querySelectorAll(".save-rank").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const tr = btn.closest("tr");
        const id = tr.dataset.id;
        const boostScore = Number(tr.querySelector(".boost").value);
        const searchRank = Number(tr.querySelector(".rank").value);
        btn.disabled = true;
        try {
          await api(`/medicines/${id}/ranking`, {
            method: "PATCH",
            body: JSON.stringify({ boostScore, searchRank }),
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
    });
    el.querySelectorAll(".toggle-lock").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const tr = btn.closest("tr");
        const id = tr.dataset.id;
        const locking = btn.dataset.active === "true";
        if (
          locking &&
          !window.confirm(
            "Hide this medicine from doctor search? Doctors will not find it no matter what they type."
          )
        ) {
          return;
        }
        await api(`/medicines/${id}/ranking`, {
          method: "PATCH",
          body: JSON.stringify({ isActive: !locking }),
        });
        await renderMedicines();
      });
    });
  }
}

async function renderOtpLogs(q) {
  if (typeof q === "string") otpUi.q = q;
  const el = document.getElementById("view-otp");
  const params = new URLSearchParams({
    page: String(otpUi.page),
    take: String(otpUi.take),
  });
  if (otpUi.q) params.set("q", otpUi.q);
  const page = asPage(await api(`/auth/otp/logs?${params}`), otpUi.take);
  otpUi.page = page.page;
  const rows = page.items;
  el.innerHTML = `
    <div class="bar">
      <h2>Login code help desk</h2>
      <p class="muted small">Find their row and read the full <strong>Code</strong> column — tell them that number so they can sign in. Prefer an <strong>active</strong> code; used or expired ones will not work.</p>
    </div>
    <div class="card list-panel">
      <form id="otp-search" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escHtml(otpUi.q)}" placeholder="Phone / email / name / code" />
        </label>
        <label><span>Page size</span>
          <select name="take">
            ${[25, 50, 100]
              .map(
                (n) =>
                  `<option value="${n}" ${otpUi.take === n ? "selected" : ""}>${n}</option>`
              )
              .join("")}
          </select>
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="submit">Apply</button>
        </div>
      </form>
      ${pagerHtml({ ...page, idPrefix: "otp-top" })}
      <div class="table-wrap">
      <table class="data-table dense">
      <thead>
        <tr>
          <th>When</th>
          <th>Recipient</th>
          <th>Code</th>
          <th>Sent by</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody>
        ${
          rows.length
            ? rows
                .map((r) => {
                  const channels = [
                    r.smsOk || r.smsProvider
                      ? `Text ${r.smsDryRun ? "(practice)" : "sent"}${r.smsError ? " · failed" : ""}`
                      : null,
                    r.emailSkipped
                      ? "Email skipped (no address)"
                      : r.email
                        ? `Email ${r.emailDryRun ? "(practice)" : r.emailOk ? "sent" : "failed"}`
                        : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const status = r.consumedAt
                    ? "used"
                    : r.active
                      ? "active"
                      : r.expired
                        ? "expired"
                        : "—";
                  return `<tr class="${r.active ? "is-active-otp" : ""}">
                    <td>${new Date(r.createdAt).toLocaleString()}</td>
                    <td>
                      <div>${escapeHtml(r.recipientName || "—")} <span class="muted small">${escapeHtml(r.role || "")}</span></div>
                      <div class="muted small">${escapeHtml(r.phone || "—")}</div>
                      <div class="muted small">${escapeHtml(r.email || "no email")}</div>
                    </td>
                    <td><code class="otp-code">${escapeHtml(r.code)}</code></td>
                    <td class="small">${channels}</td>
                    <td>${status}</td>
                  </tr>`;
                })
                .join("")
            : `<tr><td colspan="5" class="muted">No login codes logged yet.</td></tr>`
        }
      </tbody>
    </table>
      </div>
      ${pagerHtml({ ...page, idPrefix: "otp-bottom" })}
    </div>`;

  document.getElementById("otp-search").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    otpUi.q = String(fd.get("q") || "").trim();
    otpUi.take = Number(fd.get("take") || 25) || 25;
    otpUi.page = 1;
    await renderOtpLogs();
  });
  el.querySelectorAll("[data-page-go]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = Number(btn.dataset.pageGo);
      if (!Number.isFinite(next) || next < 1) return;
      otpUi.page = next;
      await renderOtpLogs();
    });
  });
}

async function renderLibrary() {
  const el = document.getElementById("view-library");
  const items = await api("/library?take=200");
  el.innerHTML = `
    <div class="bar">
      <h2>Doctor library</h2>
      <button type="button" id="lib-refresh" class="secondary">Refresh</button>
    </div>
    <p class="muted">Publish guidelines, 3D anatomy kits, case studies, journals, and how-tos. Doctors see them under Library (+ interactive Anatomy studio).</p>
    <div class="card">
      <form id="lib-form" class="stack">
        <div class="row">
          <label><span>Kind</span>
            <select name="kind" required>
              <option value="GUIDELINE">Guideline</option>
              <option value="ANATOMY">Anatomy</option>
              <option value="CASE_STUDY">Case study</option>
              <option value="JOURNAL">Journal</option>
              <option value="HOWTO">How-to</option>
            </select>
          </label>
          <label><span>Title</span><input name="title" required placeholder="e.g. Hypertension quick start" /></label>
          <label><span>Cover accent</span><input name="coverAccent" type="color" value="#0b5f4b" /></label>
        </div>
        <label><span>Summary</span><input name="summary" required placeholder="One-line teaser for the card" /></label>
        <label><span>Body (markdown-ish + photos)</span><textarea name="body" rows="8" required placeholder="# Heading&#10;&#10;> Callout quote&#10;&#10;![caption](/library/figure.svg)&#10;&#10;- bullet"></textarea></label>
        <div class="row">
          <label><span>Hero image URL</span><input name="heroImage" placeholder="/library/cover-….svg or https://…" /></label>
          <label><span>Key points ( | separated)</span><input name="keyPoints" placeholder="Confirm cuff | Recheck in 2–4 weeks" /></label>
          <label><span>Read minutes</span><input name="readingMinutes" type="number" min="1" placeholder="4" /></label>
        </div>
        <div class="row">
          <label><span>Tags (comma)</span><input name="tags" placeholder="hypertension, guideline" /></label>
          <label><span>Optional PDF / source URL</span><input name="sourceUrl" placeholder="https://… (optional)" /></label>
          <label><span>Author</span><input name="author" placeholder="Case / journal author" /></label>
          <label><span>Source label</span><input name="sourceLabel" placeholder="Journal or pack name" /></label>
        </div>
        <div class="row">
          <label><span>3D kit (anatomy)</span>
            <select name="modelKit">
              <option value="">—</option>
              <option value="heart">heart</option>
              <option value="coronary">coronary</option>
              <option value="lungs">lungs</option>
              <option value="abdomen">abdomen</option>
              <option value="brain">brain</option>
              <option value="body">body overview</option>
              <option value="cardiovascular">cardiovascular</option>
              <option value="respiratory">respiratory</option>
              <option value="digestive">digestive</option>
              <option value="nervous">nervous</option>
              <option value="musculoskeletal">musculoskeletal</option>
              <option value="urinary">urinary</option>
              <option value="endocrine">endocrine</option>
              <option value="genital">genital</option>
              <option value="integumentary">integumentary</option>
              <option value="atlas">full atlas search</option>
            </select>
          </label>
          <label><span>Sort</span><input name="sortOrder" type="number" value="100" /></label>
          <label class="field field-check">
            <span>Published</span>
            <span class="field-check-control">
              <input name="published" type="checkbox" checked />
            </span>
          </label>
        </div>
        <button type="submit">Publish article</button>
        <p id="lib-form-error" class="error" hidden></p>
      </form>
    </div>
    <table>
      <thead>
        <tr>
          <th>Kind</th>
          <th>Title</th>
          <th>Published</th>
          <th>Updated</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${
          items.length
            ? items
                .map(
                  (item) => `<tr data-id="${item.id}">
            <td><code>${item.kind}</code></td>
            <td>
              <strong>${escapeHtml(item.title)}</strong>
              <div class="muted small">${escapeHtml(item.summary || "")}</div>
            </td>
            <td>${item.published ? "yes" : "draft"}</td>
            <td class="small">${new Date(item.updatedAt).toLocaleString()}</td>
            <td>
              <button type="button" class="secondary" data-toggle-pub="${item.published ? "0" : "1"}">
                ${item.published ? "Unpublish" : "Publish"}
              </button>
              <button type="button" class="ghost" data-delete="1">Delete</button>
            </td>
          </tr>`
                )
                .join("")
            : `<tr><td colspan="5" class="muted">No library items yet — seed or publish above.</td></tr>`
        }
      </tbody>
    </table>`;

  document.getElementById("lib-refresh")?.addEventListener("click", () => void renderLibrary());
  document.getElementById("lib-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("lib-form-error");
    errEl.hidden = true;
    const fd = new FormData(e.target);
    const tags = String(fd.get("tags") || "")
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    try {
      const meta = {};
      const author = String(fd.get("author") || "").trim();
      const sourceLabel = String(fd.get("sourceLabel") || "").trim();
      const modelKit = String(fd.get("modelKit") || "").trim();
      const sourceUrl = String(fd.get("sourceUrl") || "").trim();
      const heroImage = String(fd.get("heroImage") || "").trim();
      const keyPoints = String(fd.get("keyPoints") || "")
        .split("|")
        .map((t) => t.trim())
        .filter(Boolean);
      const readingMinutes = Number(fd.get("readingMinutes") || 0);
      if (author) meta.author = author;
      if (sourceLabel) meta.source = sourceLabel;
      if (modelKit) meta.modelKit = modelKit;
      if (heroImage) meta.heroImage = heroImage;
      if (keyPoints.length) meta.keyPoints = keyPoints;
      if (readingMinutes > 0) meta.readingMinutes = readingMinutes;
      if (sourceUrl) {
        meta.previewUrl = sourceUrl;
        meta.downloadUrl = sourceUrl;
      }
      await api("/library", {
        method: "POST",
        body: JSON.stringify({
          kind: fd.get("kind"),
          title: fd.get("title"),
          summary: fd.get("summary"),
          body: fd.get("body"),
          tags,
          coverAccent: fd.get("coverAccent") || "#0b5f4b",
          sourceUrl: sourceUrl || undefined,
          meta: Object.keys(meta).length ? meta : undefined,
          sortOrder: Number(fd.get("sortOrder") || 100),
          published: fd.get("published") === "on",
        }),
      });
      await renderLibrary();
    } catch (err) {
      errEl.textContent = err.message || String(err);
      errEl.hidden = false;
    }
  });

  el.querySelectorAll("[data-toggle-pub]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest("tr")?.dataset.id;
      if (!id) return;
      try {
        await api(`/library/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ published: btn.dataset.togglePub === "1" }),
        });
        await renderLibrary();
      } catch (err) {
        alert(err.message || String(err));
      }
    });
  });

  el.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest("tr")?.dataset.id;
      if (!id || !window.confirm("Delete this library article?")) return;
      try {
        await api(`/library/${id}`, { method: "DELETE" });
        await renderLibrary();
      } catch (err) {
        alert(err.message || String(err));
      }
    });
  });
}

async function renderSyncConflicts(filter) {
  if (typeof filter === "string") {
    syncUi.filter = filter;
    syncUi.page = 1;
  }
  const el = document.getElementById("view-sync");
  const params = new URLSearchParams({
    take: String(syncUi.take),
    page: String(syncUi.page),
    status: syncUi.filter,
  });
  const data = await api(`/sync/conflicts?${params}`);
  const page = {
    items: data.conflicts || [],
    total: Number(data.total) || (data.conflicts || []).length,
    page: Number(data.page) || syncUi.page,
    take: Number(data.take) || syncUi.take,
    pageCount:
      Number(data.pageCount) ||
      Math.max(1, Math.ceil((Number(data.total) || 0) / (Number(data.take) || syncUi.take))),
  };
  syncUi.page = page.page;
  const rows = page.items;
  el.innerHTML = `
    <div class="bar">
      <h2>Offline sync issues</h2>
      <p class="muted small">Review cases where two devices changed the same record. Acknowledge or close after checking.</p>
    </div>
    <div class="card list-panel">
      <div class="list-toolbar">
        <label><span>Status</span>
          <select id="sync-conflict-filter">
            <option value="open" ${syncUi.filter === "open" ? "selected" : ""}>Open</option>
            <option value="acknowledged" ${syncUi.filter === "acknowledged" ? "selected" : ""}>Acknowledged</option>
            <option value="closed" ${syncUi.filter === "closed" ? "selected" : ""}>Closed</option>
            <option value="all" ${syncUi.filter === "all" ? "selected" : ""}>All</option>
          </select>
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="button" class="secondary" id="sync-conflicts-refresh">Refresh</button>
        </div>
      </div>
      ${pagerHtml({ ...page, idPrefix: "sync-top" })}
      <div class="table-wrap">
      <table class="data-table dense">
      <thead>
        <tr>
          <th>When</th>
          <th>Status</th>
          <th>Kind</th>
          <th>Record</th>
          <th>Reason</th>
          <th>Note</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${
          rows.length
            ? rows
                .map(
                  (r) => `<tr data-id="${escHtml(r.id)}">
            <td class="nowrap">${new Date(r.createdAt).toLocaleString()}</td>
            <td><strong>${escHtml(r.status || "open")}</strong></td>
            <td class="small">${escHtml(r.resolution || "—")}</td>
            <td class="small">${escHtml(r.entityType || "—")}</td>
            <td class="small">${escHtml(r.reason || "")}</td>
            <td class="small">${escHtml(r.adminNote || "—")}<div class="muted">${escHtml(
                    r.resolvedBy?.fullName || ""
                  )}</div></td>
            <td class="row-actions dense-actions">
              <button type="button" class="secondary" data-resolve="acknowledged">Ack</button>
              <button type="button" data-resolve="closed">Close</button>
              ${r.status !== "open" ? `<button type="button" class="ghost" data-resolve="open">Reopen</button>` : ""}
            </td>
          </tr>`
                )
                .join("")
            : `<tr><td colspan="7" class="muted">No cases for this filter.</td></tr>`
        }
      </tbody>
    </table>
      </div>
      ${pagerHtml({ ...page, idPrefix: "sync-bottom" })}
    </div>`;
  document.getElementById("sync-conflicts-refresh")?.addEventListener("click", () => {
    void renderSyncConflicts();
  });
  document.getElementById("sync-conflict-filter")?.addEventListener("change", (e) => {
    syncUi.filter = e.target.value;
    syncUi.page = 1;
    void renderSyncConflicts();
  });
  el.querySelectorAll("[data-page-go]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = Number(btn.dataset.pageGo);
      if (!Number.isFinite(next) || next < 1) return;
      syncUi.page = next;
      await renderSyncConflicts();
    });
  });
  el.querySelectorAll("[data-resolve]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest("tr")?.dataset.id;
      if (!id) return;
      const status = btn.dataset.resolve;
      const note = window.prompt(
        status === "closed" ? "Close note (optional)" : "Acknowledge note (optional)",
        ""
      );
      if (note === null) return;
      try {
        await api(`/sync/conflicts/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ status, note: note || undefined }),
        });
        await renderSyncConflicts();
      } catch (err) {
        alert(err.message || String(err));
      }
    });
  });
}

async function renderAudit() {
  const el = document.getElementById("view-audit");
  const params = new URLSearchParams({
    page: String(auditUi.page),
    take: String(auditUi.take),
  });
  const page = asPage(await api(`/audit?${params}`), auditUi.take);
  auditUi.page = page.page;
  el.innerHTML = `
    <div class="bar">
      <h2>Activity log</h2>
      <p class="muted small">Who changed what, newest first.</p>
    </div>
    <div class="card list-panel">
      ${pagerHtml({ ...page, idPrefix: "audit-top" })}
      <div class="table-wrap">
      <table class="data-table dense">
      <thead><tr><th>When</th><th>Person</th><th>Action</th><th>Record</th></tr></thead>
      <tbody>
        ${
          page.items.length
            ? page.items
                .map(
                  (r) => `<tr>
            <td class="nowrap">${new Date(r.createdAt).toLocaleString()}</td>
            <td>${escHtml(r.actor?.fullName || "—")} <span class="muted small">${escHtml(
                    r.actor?.role || ""
                  )}</span></td>
            <td class="small">${escHtml(r.action)}</td>
            <td class="small">${escHtml(r.entityType)} ${escHtml(r.entityId || "")}</td>
          </tr>`
                )
                .join("")
            : `<tr><td colspan="4" class="muted">No activity yet.</td></tr>`
        }
      </tbody>
    </table>
      </div>
      ${pagerHtml({ ...page, idPrefix: "audit-bottom" })}
    </div>`;
  el.querySelectorAll("[data-page-go]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = Number(btn.dataset.pageGo);
      if (!Number.isFinite(next) || next < 1) return;
      auditUi.page = next;
      await renderAudit();
    });
  });
}

bootSession();
