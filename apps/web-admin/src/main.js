import { startUpdates } from "../../shared/updates.mjs";
import { controlsCopy, getAdminLang, setAdminLang } from "./controls-i18n.js";
import { infoTipHtml, pageHead } from "./help.js";

startUpdates("admin");
import { closeChamberPrintEditor, openChamberPrint } from "./chamber-print.js";
import { renderPresets } from "./presets.js";
import {
  companyViewsFor,
  isCompanyRole,
  renderCompanyHome,
  renderCompanyView,
} from "./company.js";
import { blocklistHtml, mountBlocklist } from "./blocklist.js";
import { mountSpotlights, spotlightSectionHtml, spotlightsOf } from "./spotlights.js";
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
    const pharmaView = document.getElementById("view-pharma");
    if (pharmaView && !pharmaView.hidden && state.user?.role === "SUPER_ADMIN") {
      // Let a pending autosave reach the server before the page reloads its values.
      const rerender = () => {
        if (pharmaView.hidden) return;
        if (pharmaView.dataset.bindSaving === "1") window.setTimeout(rerender, 200);
        else void renderPharmaBind();
      };
      rerender();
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
  flushControls = async () => true;
  closeChamberPrintEditor();
  closeAdminModal();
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
    <button type="button" class="ghost small" data-spotlight-clear ${src ? "" : "hidden"}>${escHtml(
      controlsCopy.imageClear || "Remove image"
    )}</button>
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

function wireSpotlightImageField(root, copy, hooks = {}) {
  if (!root) return;
  const fileInput = root.querySelector('input[name="sponsorImageFile"]');
  const browseBtn = root.querySelector("[data-spotlight-browse-folder]");
  const clearBtn = root.querySelector("[data-spotlight-clear]");
  if (!fileInput) return;

  const msgHost = () => {
    const form = root.closest("form") || root;
    return hooks.msg?.() || form.querySelector("#pharma-spotlight-msg");
  };

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) setSpotlightPreview(root, file);
  });

  browseBtn?.addEventListener("click", async () => {
    const msg = msgHost();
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
    const msg = msgHost();
    try {
      await hooks.clear();
      if (msg) msg.textContent = copy?.imageCleared || "Spotlight image removed.";
      const preview = root.querySelector("[data-spotlight-preview]");
      if (preview) {
        preview.classList.add("is-empty");
        preview.innerHTML = `<span class="muted small" data-spotlight-empty>${escHtml(
          copy?.imageEmpty || "No image uploaded yet — pick a file or browse a folder."
        )}</span>`;
      }
      clearBtn.hidden = true;
      if (fileInput) fileInput.value = "";
      hooks.onCleared?.();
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

function roleLabel(role) {
  return (
    {
      SUPER_ADMIN: "Super admin",
      ADMIN: "Admin",
      DOCTOR: "Doctor",
      ASSISTANT: "Assistant",
      PATIENT: "Patient",
      PHARMACIST: "Pharmacist",
      SALES: "Sales",
      AGENT: "Agent",
      CALL_CENTER: "Call center",
      SUPPORT: "Support",
      ANALYTICS: "Analytics",
      BILLING: "Billing",
    }[role] || role
  );
}

const BILLING_STATUS_LABEL = {
  ACTIVE: "Active",
  PENDING: "Waiting for payment",
  PAST_DUE: "Past due",
  CANCELLED: "Cancelled",
  PAID: "Paid",
  REVIEW: "Needs review",
  INITIATED: "Started",
  FAILED: "Failed",
  EXPIRED: "Expired",
  NONE: "No payment",
};

function billingStatusLabel(status) {
  const s = String(status || "").toUpperCase();
  return BILLING_STATUS_LABEL[s] || s || "—";
}

function applyAdminNav(user) {
  const companyViews = new Set(companyViewsFor(user));
  const companyOnly = isCompanyRole(user.role);
  document.querySelectorAll("aside .nav").forEach((btn) => {
    const view = btn.dataset.view;
    if (CLIENT_PACKAGE && (btn.classList.contains("nav-deferred") || String(view || "").startsWith("company-"))) {
      btn.hidden = true;
      return;
    }
    if (String(view || "").startsWith("company-")) {
      btn.hidden = !companyViews.has(view);
      return;
    }
    if (companyOnly) {
      btn.hidden = view !== "dashboard";
      return;
    }
    if (["controls", "plans", "subscriptions", "releases", "pharma"].includes(view)) {
      btn.hidden = user.role !== "SUPER_ADMIN" || btn.classList.contains("nav-deferred");
      return;
    }
    btn.hidden = false;
  });
  const items = [...document.querySelectorAll("aside nav > *")];
  items.forEach((item, index) => {
    if (!item.classList.contains("nav-group")) return;
    let any = false;
    for (let i = index + 1; i < items.length && !items[i].classList.contains("nav-group"); i += 1) {
      if (!items[i].hidden) any = true;
    }
    item.hidden = !any;
  });
}

async function bootSession() {
  if (!session.token()) return showApp(false);
  try {
    state.user = await api("/auth/me");
    if (!["SUPER_ADMIN", "ADMIN", "SALES", "AGENT", "CALL_CENTER", "SUPPORT", "ANALYTICS", "BILLING"].includes(state.user.role)) {
      session.logout();
      throw new Error("Admin role required");
    }
    document.getElementById("whoami").textContent = `${state.user.fullName} · ${roleLabel(state.user.role)}`;
    applyAdminNav(state.user);
    resetAdminViews();
    showApp(true);
    const wanted = String(location.hash || "").replace(/^#/, "");
    const wantedNav =
      wanted && wanted !== "dashboard"
        ? document.querySelector(`aside .nav[data-view="${CSS.escape(wanted)}"]`)
        : null;
    if (wantedNav && !wantedNav.hidden) {
      wantedNav.click();
    } else {
      try {
        await renderDashboard();
      } catch (dashErr) {
        console.error(dashErr);
        const el = document.getElementById("view-dashboard");
        if (el) {
          el.innerHTML = `${pageHead("Dashboard", "", "")}
          <p class="error">Signed in, but dashboard failed to load: ${dashErr.message || dashErr}</p>`;
        }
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
    if (btn.hidden) return;
    if (document.getElementById("org-controls")) {
      const saved = await flushControls();
      if (!saved && !window.confirm(controlsCopy(state.lang).leaveUnsaved)) return;
      flushControls = async () => true;
      document.getElementById("view-controls").innerHTML = "";
    }
    document.querySelectorAll("aside .nav").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll("main .view").forEach((v) => (v.hidden = true));
    document.getElementById(`view-${view}`).hidden = false;
    const nextHash = `#${view}`;
    if (location.hash !== nextHash) history.replaceState(null, "", nextHash);
    if (view === "dashboard") await renderDashboard();
    if (String(view || "").startsWith("company-")) {
      await renderCompanyView(view, companyCtx());
    }
    if (view === "pharma") await renderPharmaBind();
    if (view === "controls") await renderControls();
    if (view === "plans") await renderPlans();
    if (view === "subscriptions") await renderSubscriptions();
    if (view === "releases") await renderReleases();
    if (view === "users") await renderUsers();
    if (view === "chambers") await renderChambers();
    if (view === "medicines") await renderMedicines();
    if (view === "presets")
      await renderPresets({
        api,
        escHtml,
        asPage,
        pagerHtml,
        isSuper: state.user?.role === "SUPER_ADMIN",
        openModal: openAdminModal,
        closeModal: closeAdminModal,
      });
    if (view === "otp") await renderOtpLogs();
    if (view === "library") await renderLibrary();
    if (view === "sync") await renderSyncConflicts();
    if (view === "audit") await renderAudit();
  });
});

window.addEventListener("hashchange", () => {
  if (!state.user || document.getElementById("app-view")?.hidden) return;
  const view = String(location.hash || "").replace(/^#/, "") || "dashboard";
  const nav = document.querySelector(`aside .nav[data-view="${CSS.escape(view)}"]`);
  if (!nav || nav.hidden || nav.classList.contains("active")) return;
  nav.click();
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
    // An open modal is the current task; reloading the page underneath would hide it.
    if (document.getElementById("admin-modal") || document.querySelector(".chamber-print-editor")) return;
    const root = document.getElementById(`view-${view}`);
    const active = document.activeElement;
    const editing =
      root &&
      (root.querySelector(".bind-modal:not([hidden])") ||
        root.dataset.bindSaving === "1" ||
        (active &&
          root.contains(active) &&
          (active.matches("input, textarea, select") || active.isContentEditable)));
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
  "appointments",
  "printProfiles",
  "assistants",
  "chambers",
  "doctorItems",
  "eyeGlass",
  "dentalChart",
  "dietChart",
  "physiotherapy",
  "whatsapp",
  "queueScreen",
  "visitFees",
  "assistantPresence",
  "dayClose",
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
  appointments: "Appointments",
  printProfiles: "Print profiles",
  assistants: "Assistants",
  chambers: "Chambers",
  doctorItems: "Templates, groups, My items",
  eyeGlass: "Eye glass",
  dentalChart: "Dental chart",
  dietChart: "Diet chart",
  physiotherapy: "Physiotherapy",
  whatsapp: "WhatsApp",
  queueScreen: "Queue display",
  visitFees: "Visit fees",
  assistantPresence: "Assistant presence",
  dayClose: "Day close",
};

/** Same switch shown in Doctor features and Clinic ops. */
const MIRROR_FLAGS = [
  "patientRegisterEnabled",
  "queueEnabled",
  "syncPushEnabled",
  "appointmentsEnabled",
  "queueScreenEnabled",
  "visitFeesEnabled",
  "assistantPresenceEnabled",
  "dayCloseEnabled",
];

const DOCTOR_FLAG_FIELDS = [
  "helperEnabled",
  "helperDiagnoseEnabled",
  "libraryEnabled",
  "dictationEnabled",
  "anatomy3dEnabled",
  "medicineSearchEnabled",
  "prescriptionSignEnabled",
  "printEnabled",
  "shareEnabled",
  "whatsappEnabled",
  "printProfilesEnabled",
  "assistantsEnabled",
  "chambersEnabled",
  "doctorItemsEnabled",
  "eyeGlassEnabled",
  "dentalChartEnabled",
  "dietChartEnabled",
  "physiotherapyEnabled",
  ...MIRROR_FLAGS,
];

const CLINIC_OPS_FIELDS = [...MIRROR_FLAGS];

const SCOPE_FLAGS = PLAN_FEATURE_KEYS.map((key) => ({
  key,
  field: `${key}Enabled`,
}));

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
  return `<span class="pill ${cls}">${escapeHtml(billingStatusLabel(s))}</span>`;
}

function closeAdminModal() {
  for (const item of [...anchoredLists]) {
    if (!item.list.isConnected || !item.anchor.isConnected) clearAnchoredList(item.list);
  }
  document.getElementById("admin-modal")?.remove();
  document.removeEventListener("keydown", adminModalOnKey);
}

/** User dismissals wait while a modal is saving (`data-busy`). */
function dismissAdminModal() {
  const modal = document.getElementById("admin-modal");
  if (modal?.dataset.busy === "1") return;
  closeAdminModal();
  if (modal?.returnFocus?.isConnected) modal.returnFocus.focus({ preventScroll: true });
}

function adminModalOnKey(e) {
  if (e.key === "Escape") dismissAdminModal();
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
    if (e.target === modal || e.target.closest("[data-admin-modal-close]")) dismissAdminModal();
  });
  document.addEventListener("keydown", adminModalOnKey);
  document.body.appendChild(modal);
  modal.querySelector("input, select, textarea, button")?.focus?.();
  return modal;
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
      <label><span>Price (BDT)</span><input name="priceBdt" type="number" min="0" value="${p.priceBdt ?? 1990}" required /></label>
      <label><span>Interval (months)</span><input name="intervalMonths" type="number" min="1" value="${p.intervalMonths || 1}" /></label>
      <label><span>Badge</span><input name="badge" value="${escapeAttr(p.badge || "")}" placeholder="Most popular" /></label>
      <label><span>Trial days</span><input name="trialDays" type="number" min="0" value="${p.trialDays || 0}" /></label>
      ${
        editing
          ? ""
          : `<label><span>Sort order</span><input name="sortOrder" type="number" value="${p.sortOrder ?? 100}" /></label>`
      }
      <label class="span-2"><span>Description</span><input name="description" value="${escapeAttr(p.description || "")}" placeholder="Who this plan is for" /></label>
      <label class="span-2"><span>Description (BN)</span><input name="descriptionBn" value="${escapeAttr(p.descriptionBn || "")}" placeholder="ঐচ্ছিক" /></label>
      ${
        editing
          ? `<label class="field field-check plan-store-listing">
              <span>Store listing</span>
              <span class="field-check-control">
                <input name="isActive" type="checkbox" ${p.isActive ? "checked" : ""} />
                <span class="field-check-caption">Show this plan in the store and on the clinic plan page. Uncheck to hide it from new sign-ups.</span>
              </span>
            </label>`
          : ""
      }
    </div>
    <div class="feat-block">
      <div class="field-label">Features included</div>
      ${featureChecks(editing ? `edit-${p.id}` : "create", p.features)}
    </div>`;
}

async function renderPlans() {
  const el = document.getElementById("view-plans");
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `${pageHead("Plans", "", "")}
      <p class="error">Only a Super admin can manage subscription plans and pricing.</p>`;
    return;
  }
  closeAdminModal();
  const plans = await api("/billing/plans/all");
  el.innerHTML = `
    ${pageHead(
      "Plans",
      "These are the plans a clinic can buy. Prices are in taka.",
      "Create a plan, set the price and the features it includes, then leave it Active so the store can show it. A clinic on that plan uses those features. Checkout uses SSLCommerz.",
      `<button type="button" id="plan-create-open">Create plan</button>`
    )}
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
          <p class="muted small">${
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

function subscriptionPeriodText(s) {
  const start = s.currentPeriodStart ? new Date(s.currentPeriodStart).toLocaleDateString() : "—";
  const end = s.currentPeriodEnd ? new Date(s.currentPeriodEnd).toLocaleDateString() : "No end date";
  return `${start} → ${end}`;
}

function matchesQuery(haystack, q) {
  if (!q) return true;
  return haystack.toLowerCase().includes(q);
}

async function renderSubscriptions() {
  const el = document.getElementById("view-subscriptions");
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `${pageHead("Subscriptions", "", "")}
      <p class="error">Only a Super admin can activate clinic subscriptions.</p>`;
    return;
  }
  closeAdminModal();
  const [rows, gateway, payments] = await Promise.all([
    api("/billing/subscriptions"),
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
  const planNames = [...new Set(rows.map((s) => s.plan?.name).filter(Boolean))].sort();
  const filters = {
    q: el.dataset.subQ || "",
    status: el.dataset.filterStatus || "",
    plan: el.dataset.subPlan || "",
    pay: el.dataset.subPay || "",
    payQ: el.dataset.payQ || "",
    payStatus: el.dataset.payStatus || "",
  };

  const visibleSubs = () => {
    const q = filters.q.trim().toLowerCase();
    return rows.filter((s) => {
      if (filters.status && s.status !== filters.status) return false;
      if (filters.plan && s.plan?.name !== filters.plan) return false;
      const payStatus = s.payments?.[0]?.status || "";
      if (filters.pay === "NONE" && payStatus) return false;
      if (filters.pay && filters.pay !== "NONE" && payStatus !== filters.pay) return false;
      const text = [s.clinic?.name, s.clinic?.inviteCode, s.clinic?.phone, s.plan?.name, s.status, payStatus]
        .filter(Boolean)
        .join(" ");
      return matchesQuery(text, q);
    });
  };

  const visiblePays = () => {
    const q = filters.payQ.trim().toLowerCase();
    return (payments || []).filter((p) => {
      if (filters.payStatus && p.status !== filters.payStatus) return false;
      const text = [p.clinic?.name, p.clinic?.inviteCode, p.plan?.name, p.status, p.tranId, p.invoice?.number]
        .filter(Boolean)
        .join(" ");
      return matchesQuery(text, q);
    });
  };

  const subRowsHtml = (list) =>
    list.length
      ? list
          .map((s) => {
            const pay = s.payments?.[0];
            return `<tr data-sub-id="${escapeAttr(s.id)}">
              <td><strong>${escapeHtml(s.clinic?.name || "—")}</strong><div class="muted small">${escapeHtml(s.clinic?.inviteCode || "—")}</div></td>
              <td>${escapeHtml(s.plan?.name || "—")}<div class="muted small">৳${s.plan?.priceBdt ?? "—"}</div></td>
              <td>${statusPill(s.status)}</td>
              <td class="small nowrap">${escapeHtml(subscriptionPeriodText(s))}</td>
              <td>${pay ? statusPill(pay.status) : `<span class="muted small">None</span>`}</td>
              <td><button type="button" class="secondary sub-open">Open</button></td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="6" class="muted">No subscriptions match these filters.</td></tr>`;

  const payRowsHtml = (list) =>
    list.length
      ? list
          .map(
            (p) => `<tr data-pay-id="${escapeAttr(p.id)}">
              <td><strong>${escapeHtml(p.clinic?.name || "—")}</strong></td>
              <td class="nowrap">৳${Number(p.amountBdt || 0).toLocaleString("en-BD")}</td>
              <td>${escapeHtml(p.plan?.name || "—")}</td>
              <td>${statusPill(p.status)}</td>
              <td class="small">${escapeHtml(p.invoice?.number || "—")}</td>
              <td class="small">${escapeHtml(p.tranId || "—")}</td>
              <td><button type="button" class="secondary pay-open">Open</button></td>
            </tr>`
          )
          .join("")
      : `<tr><td colspan="7" class="muted">No payments match these filters.</td></tr>`;

  el.innerHTML = `
    ${pageHead(
      "Subscriptions",
      `One plan covers the whole clinic. Payment gateway: ${gateway?.sandbox ? "practice mode" : "live"}.`,
      "Search the clinic, open the row, then confirm or extend the plan. Waiting for payment means the clinic has not finished checkout. Past due means the paid period has ended."
    )}
    <div class="billing-kpis billing-kpis-compact">
      <div class="card"><span class="muted small">Active</span><strong>${counts.ACTIVE || 0}</strong></div>
      <div class="card"><span class="muted small">Waiting for payment</span><strong>${counts.PENDING || 0}</strong></div>
      <div class="card"><span class="muted small">Past due</span><strong>${counts.PAST_DUE || 0}</strong></div>
      <div class="card"><span class="muted small">Collected</span><strong>৳${paidTotal.toLocaleString("en-BD")}</strong></div>
    </div>
    <section class="card list-panel billing-list">
      <form id="sub-filter" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escapeAttr(filters.q)}" placeholder="Clinic, invite, phone, plan" />
        </label>
        <label><span>Status</span>
          <select name="status">
            <option value="">All</option>
            ${["PENDING", "ACTIVE", "PAST_DUE", "CANCELLED"]
              .map((s) => `<option value="${s}" ${filters.status === s ? "selected" : ""}>${billingStatusLabel(s)}</option>`)
              .join("")}
          </select>
        </label>
        <label><span>Plan</span>
          <select name="plan">
            <option value="">All plans</option>
            ${planNames
              .map((name) => `<option value="${escapeAttr(name)}" ${filters.plan === name ? "selected" : ""}>${escapeHtml(name)}</option>`)
              .join("")}
          </select>
        </label>
        <label><span>Payment</span>
          <select name="pay">
            <option value="">All</option>
            <option value="NONE" ${filters.pay === "NONE" ? "selected" : ""}>No payment</option>
            ${["PENDING", "PAID", "REVIEW", "CANCELLED", "FAILED", "EXPIRED"]
              .map((s) => `<option value="${s}" ${filters.pay === s ? "selected" : ""}>${billingStatusLabel(s)}</option>`)
              .join("")}
          </select>
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="button" class="secondary" id="sub-filter-reset">Reset</button>
        </div>
      </form>
      <p class="muted small" id="sub-filter-count"></p>
      <div class="table-wrap">
        <table class="data-table dense">
          <thead><tr><th>Clinic</th><th>Plan</th><th>Status</th><th>Period</th><th>Payment</th><th></th></tr></thead>
          <tbody id="sub-table-body"></tbody>
        </table>
      </div>
    </section>
    <section class="card list-panel billing-list">
      <div class="bar tight"><h3>Gateway payments</h3></div>
      <form id="pay-filter" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escapeAttr(filters.payQ)}" placeholder="Clinic, transaction, invoice" />
        </label>
        <label><span>Status</span>
          <select name="status">
            <option value="">All</option>
            ${["INITIATED", "PENDING", "PAID", "REVIEW", "FAILED", "CANCELLED", "EXPIRED"]
              .map((s) => `<option value="${s}" ${filters.payStatus === s ? "selected" : ""}>${billingStatusLabel(s)}</option>`)
              .join("")}
          </select>
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="button" class="secondary" id="pay-filter-reset">Reset</button>
        </div>
      </form>
      <p class="muted small" id="pay-filter-count"></p>
      <div class="table-wrap">
        <table class="data-table dense">
          <thead><tr><th>Clinic</th><th>Amount</th><th>Plan</th><th>Status</th><th>Invoice</th><th>Transaction</th><th></th></tr></thead>
          <tbody id="pay-table-body"></tbody>
        </table>
      </div>
    </section>`;

  const paint = () => {
    const subs = visibleSubs();
    const pays = visiblePays();
    el.querySelector("#sub-table-body").innerHTML = subRowsHtml(subs);
    el.querySelector("#pay-table-body").innerHTML = payRowsHtml(pays);
    el.querySelector("#sub-filter-count").textContent = `${subs.length} of ${rows.length} subscriptions`;
    el.querySelector("#pay-filter-count").textContent = `${pays.length} of ${(payments || []).length} payments`;
    bindRowActions();
  };

  const bindRowActions = () => {
    el.querySelectorAll(".sub-open").forEach((btn) => {
      btn.addEventListener("click", () => openSub(btn.closest("tr")?.dataset.subId));
    });
    el.querySelectorAll(".pay-open").forEach((btn) => {
      btn.addEventListener("click", () => openPay(btn.closest("tr")?.dataset.payId));
    });
  };

  const subForm = el.querySelector("#sub-filter");
  const payForm = el.querySelector("#pay-filter");
  const readSubFilters = () => {
    filters.q = String(subForm.q.value || "");
    filters.status = String(subForm.status.value || "");
    filters.plan = String(subForm.plan.value || "");
    filters.pay = String(subForm.pay.value || "");
    el.dataset.subQ = filters.q;
    el.dataset.filterStatus = filters.status;
    el.dataset.subPlan = filters.plan;
    el.dataset.subPay = filters.pay;
    paint();
  };
  const readPayFilters = () => {
    filters.payQ = String(payForm.q.value || "");
    filters.payStatus = String(payForm.status.value || "");
    el.dataset.payQ = filters.payQ;
    el.dataset.payStatus = filters.payStatus;
    paint();
  };
  subForm.addEventListener("input", readSubFilters);
  subForm.addEventListener("change", readSubFilters);
  payForm.addEventListener("input", readPayFilters);
  payForm.addEventListener("change", readPayFilters);
  el.querySelector("#sub-filter-reset").addEventListener("click", () => {
    subForm.reset();
    subForm.q.value = "";
    subForm.status.value = "";
    subForm.plan.value = "";
    subForm.pay.value = "";
    readSubFilters();
  });
  el.querySelector("#pay-filter-reset").addEventListener("click", () => {
    payForm.q.value = "";
    payForm.status.value = "";
    readPayFilters();
  });
  paint();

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
          <div><span class="field-label">Period</span><p class="small">${escapeHtml(subscriptionPeriodText(sub))}</p></div>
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
}

/* ---------- Shared "i" help buttons (same look as the Pharma bind one) ---------- */
function openInfoTip() {
  return document.querySelector('[data-info-tip] > [aria-expanded="true"]');
}

function closeInfoTip() {
  const btn = openInfoTip();
  if (!btn) return null;
  btn.setAttribute("aria-expanded", "false");
  btn.nextElementSibling.hidden = true;
  return btn;
}

/** Fixed to the viewport, so modal and card edges never clip the text. */
function placeInfoTip(btn) {
  const pop = btn.nextElementSibling;
  const anchor = btn.getBoundingClientRect();
  const gap = 8;
  const edge = 12;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const width = pop.offsetWidth;
  const height = pop.offsetHeight;
  const left = Math.max(edge, Math.min(anchor.left, vw - width - edge));
  let top = anchor.bottom + gap;
  if (top + height > vh - edge) top = Math.max(edge, anchor.top - gap - height);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}

(function wireInfoTips() {
  document.addEventListener("click", (e) => {
    const tip = e.target.closest?.("[data-info-tip]");
    const btn = e.target.closest?.("[data-info-tip] > .bind-info-btn");
    if (tip && !btn) return;
    const wasOpen = btn?.getAttribute("aria-expanded") === "true";
    closeInfoTip();
    if (!btn || wasOpen) return;
    e.preventDefault();
    btn.setAttribute("aria-expanded", "true");
    btn.nextElementSibling.hidden = false;
    placeInfoTip(btn);
  });
  // Capture on window runs before a modal's own Escape handler.
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape") return;
      const btn = closeInfoTip();
      if (!btn) return;
      e.stopImmediatePropagation();
      btn.focus({ preventScroll: true });
    },
    true
  );
  const follow = () => {
    const btn = openInfoTip();
    if (btn) placeInfoTip(btn);
  };
  window.addEventListener("scroll", follow, true);
  window.addEventListener("resize", follow);
})();

const RELEASE_HELP = {
  page: "Upload the Windows build to the update feed so every installed doctor app can update itself. The store’s download button offers the release marked as latest.",
  feed: "Installed apps check this feed for a newer version. They read <code>latest.yml</code> to find the installer. You can also fill the feed with <code>scripts/publish-desktop-update.ps1</code>.",
  store: "The store’s Windows download button offers the release marked as latest. If that file is missing from the feed, the store offers the installer that is on the feed.",
  builds: "The 50 most recent builds, newest first. The <strong>Latest</strong> badge decides which one the store offers. Installed apps always update from the feed.",
  publish: "Take <code>ClinicalOS-Setup-*.exe</code> and <code>latest.yml</code> from <code>apps/desktop/release/</code> after a build. File names may only use letters, digits, and <code>. _ + -</code>. Up to 600 MB per file.",
  blockmap: "The <code>.exe.blockmap</code> file from the same build. With it, apps download only the parts of the installer that changed.",
  version: "Leave empty to use the version in <code>latest.yml</code>. An override changes only this release entry. Installed apps still follow <code>latest.yml</code>. Publishing a version that already exists replaces that entry.",
  latest: "Tick this to offer the build on the store’s download button. The previous latest release loses its badge.",
  register: "Use this when the installer is already hosted somewhere else. Only its details are saved here, so installed apps will not update from it automatically.",
  sha: "An optional checksum saved with the release, so the downloaded file can be checked for damage or tampering.",
  makeLatest: "Moves the store’s download button to this build. Installed apps keep updating from the feed.",
};

async function renderReleases(notice = "") {
  const el = document.getElementById("view-releases");
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `${pageHead("Desktop releases", "", "")}
      <p class="error">Only a Super admin can publish installer files.</p>`;
    return;
  }
  closeAdminModal();
  let rows, feed, store;
  try {
    [rows, feed, store] = await Promise.all([
      api("/releases"),
      api("/releases/feed-status").catch(() => null),
      api("/releases/latest?platform=win").catch(() => null),
    ]);
  } catch (err) {
    el.innerHTML = `${pageHead("Desktop releases", "", "")}
      <p class="error">${escapeHtml(err.message || "Could not load desktop releases")}</p>`;
    return;
  }
  const feedUrl = feed?.feedUrl || "(API)/updates/desktop";
  const feedReady = !!feed?.hasLatestYml;
  const feedFiles = Array.isArray(feed?.files) ? feed.files : [];
  const feedPrefix = `${feed?.publicPrefix || "/updates/desktop"}/`;
  const fileCount = `${feedFiles.length} file${feedFiles.length === 1 ? "" : "s"}`;
  const feedPill = !feed
    ? '<span class="pill bad">Unavailable</span>'
    : feedReady
      ? '<span class="pill ok">Ready</span>'
      : '<span class="pill warn">Not set up</span>';

  const marked = rows.find((r) => r.isLatest && (r.platform || "win") === "win") || null;
  const offered = store ? (store.available ? store : null) : marked;
  const fellBack = !!(store?.available && marked && store.fileName !== marked.fileName);

  const missingFromFeed = (r) =>
    !!feed && String(r.downloadUrl || "").includes(feedPrefix) && !feedFiles.includes(r.fileName);
  const missingPill = '<span class="pill warn">File missing</span>';
  const latestPill = '<span class="pill ok">Latest</span>';
  const dateText = (v, full) =>
    v ? (full ? new Date(v).toLocaleString() : new Date(v).toLocaleDateString()) : "—";
  const linkHtml = (url) => {
    const href = safeHttpUrl(url);
    return href
      ? `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`
      : `<span class="muted">${escapeHtml(url || "—")}</span>`;
  };

  el.innerHTML = `
    ${pageHead(
      "Desktop releases",
      "Publish a Windows build so installed doctor apps can update, and the store can offer the download.",
      RELEASE_HELP.page,
      `<div class="rel-actions">
        <button type="button" class="secondary" id="rel-register-open">Register URL</button>
        <button type="button" id="rel-publish-open">Publish update</button>
      </div>`
    )}
    <p id="rel-notice" class="rel-notice" role="status" ${notice ? "" : "hidden"}>${escapeHtml(notice)}</p>

    <section class="rel-summary">
      <article class="card rel-tile">
        <div class="rel-title"><span class="field-label">Update feed</span>${infoTipHtml("About the update feed", RELEASE_HELP.feed)}</div>
        <div class="plan-tile-top">
          <strong class="plan-tile-price">${feedReady ? `v${escapeHtml(feed.latestYmlVersion || "?")}` : feed ? "No feed yet" : "Unknown"}</strong>
          ${feedPill}
        </div>
        <div class="plan-tile-foot">
          <span class="muted small">${!feed ? "Could not read the feed status" : feedReady ? `${fileCount} on the server` : "latest.yml is missing"}</span>
          <button type="button" class="secondary" id="rel-feed-open" aria-label="Open update feed details">Open</button>
        </div>
      </article>
      <article class="card rel-tile">
        <div class="rel-title"><span class="field-label">Store download</span>${infoTipHtml("About the store download", RELEASE_HELP.store)}</div>
        <div class="plan-tile-top">
          <strong class="plan-tile-price">${offered ? `v${escapeHtml(offered.version)}` : "Nothing offered"}</strong>
          ${
            fellBack
              ? '<span class="pill warn">Fallback</span>'
              : offered
                ? '<span class="pill ok">Live</span>'
                : '<span class="pill warn">Off</span>'
          }
        </div>
        <p class="muted small rel-note">${escapeHtml(
          fellBack
            ? `v${marked.version} is marked latest, but its file is missing. The store is offering v${offered.version} instead.`
            : offered?.fileName || "No release is marked as latest"
        )}</p>
      </article>
      <article class="card rel-tile">
        <div class="rel-title"><span class="field-label">Newest build</span></div>
        <div class="plan-tile-top">
          <strong class="plan-tile-price">${rows[0] ? `v${escapeHtml(rows[0].version)}` : "None yet"}</strong>
        </div>
        <p class="muted small">${rows[0] ? `Published ${escapeHtml(dateText(rows[0].publishedAt))}` : "Publish an update to get started"}</p>
      </article>
    </section>

    <section class="billing-pay-block">
      <div class="bar tight">
        <div class="rel-title"><h3>Published builds</h3>${infoTipHtml("About published builds", RELEASE_HELP.builds)}</div>
        <span class="muted small">${rows.length} release${rows.length === 1 ? "" : "s"}</span>
      </div>
      <div class="billing-card-grid">
      ${
        rows.length
          ? rows
              .map(
                (r) => `<article class="card rel-tile" data-rel-id="${escapeAttr(r.id)}">
            <div class="plan-tile-top">
              <strong class="plan-tile-price">v${escapeHtml(r.version)}</strong>
              ${r.isLatest ? latestPill : ""}
              ${missingFromFeed(r) ? missingPill : ""}
            </div>
            <p class="small rel-line" title="${escapeAttr(r.fileName)}">${escapeHtml(r.fileName)}</p>
            <p class="muted small plan-tile-desc">${escapeHtml(r.releaseNotes || "No release notes.")}</p>
            <div class="plan-tile-foot">
              <span class="muted small">${escapeHtml(dateText(r.publishedAt))}</span>
              <span class="rel-card-actions">
                ${
                  fellBack && !r.isLatest && !missingFromFeed(r)
                    ? `<button type="button" class="rel-make-latest" data-rel-id="${escapeAttr(r.id)}">Use for store</button>`
                    : ""
                }
                <button type="button" class="secondary rel-open" aria-label="Open v${escapeAttr(r.version)}">Open</button>
              </span>
            </div>
          </article>`
              )
              .join("")
          : `<div class="card empty-state"><p class="muted">No releases published.</p></div>`
      }
      </div>
    </section>`;

  const openModal = (opener, { help, ...opts }) => {
    const modal = openAdminModal(opts);
    modal.classList.add("rel-modal");
    modal.returnFocus = opener;
    if (help) {
      const head = modal.querySelector("#admin-modal-title");
      const wrap = document.createElement("div");
      wrap.className = "rel-title rel-modal-title";
      head.replaceWith(wrap);
      wrap.append(head);
      wrap.insertAdjacentHTML("beforeend", infoTipHtml(`Help: ${opts.title}`, help));
    }
    return modal;
  };

  const field = (id, label, control, { help = "", wide = false } = {}) => `
    <div class="field${wide ? " span-2" : ""}">
      <div class="rel-title">
        <label class="field-label" for="${id}">${label}</label>
        ${help ? infoTipHtml(`About ${label}`, help) : ""}
      </div>
      ${control}
    </div>`;
  const latestCheck = `<span class="rel-title rel-latest-check">
      <label class="field-check-control"><input name="isLatest" type="checkbox" checked />
        <span class="field-check-caption">Mark as latest on the store</span></label>
      ${infoTipHtml("About marking as latest", RELEASE_HELP.latest)}
    </span>`;
  const actions = (msgId, buttonHtml) => `
    <div class="panel-actions">${buttonHtml}<p id="${msgId}" class="muted small rel-msg" role="status"></p></div>`;
  const detail = (label, html, wide = false) =>
    `<div class="${wide ? "rel-detail-wide" : ""}"><span class="field-label">${label}</span>${html}</div>`;

  /** One request at a time; the modal stays open until it settles. */
  const runBusy = async (modal, btn, msg, busyText, request) => {
    if (modal.dataset.busy === "1") return;
    const setBusy = (on) => {
      modal.dataset.busy = on ? "1" : "0";
      btn.disabled = on;
      modal.querySelector("[data-admin-modal-close]").disabled = on;
    };
    setBusy(true);
    msg.classList.remove("error");
    msg.textContent = busyText;
    let done;
    try {
      done = await request();
    } catch (err) {
      setBusy(false);
      msg.classList.add("error");
      msg.textContent = err.message || "Request failed";
      return;
    }
    setBusy(false);
    await renderReleases(done);
    document.getElementById("rel-publish-open")?.focus({ preventScroll: true });
  };

  const feedBtn = document.getElementById("rel-feed-open");
  feedBtn.addEventListener("click", () => {
    openModal(feedBtn, {
      title: "Update feed",
      help: RELEASE_HELP.feed,
      bodyHtml: `
        <div class="admin-detail-grid">
          ${detail("Status", feedPill)}
          ${detail("Version", `<strong>${feedReady ? `v${escapeHtml(feed.latestYmlVersion || "?")}` : "—"}</strong>`)}
          ${detail("Feed URL", `<p class="small"><code>${escapeHtml(feedUrl)}</code></p>`, true)}
          ${detail(
            `Files on the server (${feedFiles.length})`,
            feedFiles.length
              ? `<ul class="rel-files small">${feedFiles.map((f) => `<li><code>${escapeHtml(f)}</code></li>`).join("")}</ul>`
              : `<p class="muted small">${feed ? "No files yet." : "Could not read the feed status."}</p>`,
            true
          )}
        </div>
        <div class="panel-actions"><button type="button" data-rel-publish>Publish update</button></div>`,
    })
      .querySelector("[data-rel-publish]")
      .addEventListener("click", () => openPublish(feedBtn));
  });

  const openPublish = (opener) => {
    const modal = openModal(opener, {
      title: "Publish update",
      subtitle: "Upload a Windows build so installed apps update themselves.",
      help: RELEASE_HELP.publish,
      wide: true,
      bodyHtml: `<form id="publish-feed" class="stack">
        <div class="form-grid form-grid-2">
          ${field("rel-installer", "Installer (.exe)", '<input id="rel-installer" name="installer" type="file" accept=".exe" required />')}
          ${field("rel-yml", "latest.yml", '<input id="rel-yml" name="latestYml" type="file" accept=".yml,.yaml" required />')}
          ${field("rel-blockmap", "Blockmap (optional)", '<input id="rel-blockmap" name="blockmap" type="file" accept=".blockmap" />', { help: RELEASE_HELP.blockmap })}
          ${field("rel-version", "Version override", '<input id="rel-version" name="version" placeholder="From latest.yml if empty" autocomplete="off" />', { help: RELEASE_HELP.version })}
          ${field("rel-notes", "Release notes", '<textarea id="rel-notes" name="releaseNotes" rows="3"></textarea>', { wide: true })}
        </div>
        ${actions("feed-msg", `<button type="submit">Upload &amp; publish feed</button>${latestCheck}`)}
      </form>`,
    });
    modal.querySelector("#rel-installer").focus();
    const form = modal.querySelector("#publish-feed");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const msg = modal.querySelector("#feed-msg");
      const f = form.elements;
      const installer = f.installer.files?.[0];
      const latestYml = f.latestYml.files?.[0];
      const blockmap = f.blockmap.files?.[0];
      if (!installer || !latestYml) {
        msg.classList.add("error");
        msg.textContent = "Installer and latest.yml are required.";
        return;
      }
      const fd = new FormData();
      fd.append("installer", installer);
      fd.append("latestYml", latestYml);
      if (blockmap) fd.append("blockmap", blockmap);
      const version = f.version.value.trim();
      if (version) fd.append("version", version);
      const notes = f.releaseNotes.value.trim();
      if (notes) fd.append("releaseNotes", notes);
      fd.append("isLatest", f.isLatest.checked ? "true" : "false");
      void runBusy(modal, form.querySelector('[type="submit"]'), msg, "Uploading… keep this window open.", async () => {
        const res = await apiUpload("/releases/publish-feed", fd);
        return `Published v${res?.release?.version || "?"} to ${res?.feedUrl || feedUrl}`;
      });
    });
  };
  const publishBtn = document.getElementById("rel-publish-open");
  publishBtn.addEventListener("click", () => openPublish(publishBtn));

  const registerBtn = document.getElementById("rel-register-open");
  registerBtn.addEventListener("click", () => {
    const modal = openModal(registerBtn, {
      title: "Register URL",
      subtitle: "List an installer that is already hosted elsewhere.",
      help: RELEASE_HELP.register,
      wide: true,
      bodyHtml: `<form id="create-release" class="stack">
        <div class="form-grid form-grid-2">
          ${field("reg-version", "Version", '<input id="reg-version" name="version" required placeholder="0.1.0" autocomplete="off" />')}
          ${field("reg-file", "File name", '<input id="reg-file" name="fileName" required placeholder="ClinicalOS-Setup-0.1.0.exe" autocomplete="off" />')}
          ${field("reg-url", "Download URL", '<input id="reg-url" name="downloadUrl" required placeholder="https://…/ClinicalOS-Setup.exe" autocomplete="off" />', { wide: true })}
          ${field("reg-sha", "SHA-256 (optional)", '<input id="reg-sha" name="sha256" placeholder="Hex digest" autocomplete="off" />', { help: RELEASE_HELP.sha, wide: true })}
          ${field("reg-notes", "Release notes", '<textarea id="reg-notes" name="releaseNotes" rows="3"></textarea>', { wide: true })}
        </div>
        ${actions("release-msg", `<button type="submit">Publish release</button>${latestCheck}`)}
      </form>`,
    });
    modal.querySelector("#reg-version").focus();
    const form = modal.querySelector("#create-release");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const text = (k) => String(fd.get(k) || "").trim();
      const version = text("version");
      void runBusy(modal, form.querySelector('[type="submit"]'), modal.querySelector("#release-msg"), "Publishing…", async () => {
        await api("/releases", {
          method: "POST",
          body: JSON.stringify({
            version,
            fileName: text("fileName"),
            downloadUrl: text("downloadUrl"),
            sha256: text("sha256") || undefined,
            releaseNotes: text("releaseNotes") || undefined,
            platform: "win",
            isLatest: fd.get("isLatest") === "on",
          }),
        });
        return `Registered v${version}.`;
      });
    });
  });

  el.querySelectorAll(".rel-make-latest").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.relId;
      const row = rows.find((item) => item.id === id);
      if (!row) return;
      if (!window.confirm(`Offer v${row.version} as the store download?`)) return;
      btn.disabled = true;
      try {
        await api(`/releases/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ isLatest: true }),
        });
        await renderReleases(`v${row.version} is now the store download.`);
      } catch (err) {
        btn.disabled = false;
        const notice = document.getElementById("rel-notice");
        if (notice) {
          notice.hidden = false;
          notice.textContent = err.message || "Could not update the store download.";
        }
      }
    });
  });

  el.querySelectorAll(".rel-open").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = rows.find((row) => row.id === btn.closest(".rel-tile").dataset.relId);
      if (!r) return;
      const missing = missingFromFeed(r);
      const modal = openModal(btn, {
        title: `Release v${r.version}`,
        bodyHtml: `
          <div class="admin-detail-grid">
            ${detail("Status", `<span class="plan-tile-top">${r.isLatest ? latestPill : '<span class="pill">Listed</span>'}${missing ? missingPill : ""}</span>`)}
            ${detail("Published", `<p class="small">${escapeHtml(dateText(r.publishedAt, true))}</p>`)}
            ${detail("File name", `<p class="small">${escapeHtml(r.fileName || "—")}${missing ? '<br /><span class="muted">This file is no longer on the update feed.</span>' : ""}</p>`, true)}
            ${detail("Download URL", `<p class="small">${linkHtml(r.downloadUrl)}</p>`, true)}
            ${detail("SHA-256", r.sha256 ? `<p class="small"><code>${escapeHtml(r.sha256)}</code></p>` : '<p class="muted small">Not recorded</p>', true)}
            ${detail("Release notes", `<p class="small rel-notes${r.releaseNotes ? "" : " muted"}">${escapeHtml(r.releaseNotes || "No release notes.")}</p>`, true)}
          </div>
          ${
            r.isLatest
              ? ""
              : actions(
                  "rel-modal-msg",
                  `<span class="rel-title"><button type="button" class="rel-latest">Make latest</button>${infoTipHtml("About Make latest", RELEASE_HELP.makeLatest)}</span>`
                )
          }`,
      });
      const makeLatest = modal.querySelector(".rel-latest");
      makeLatest?.addEventListener("click", () => {
        void runBusy(modal, makeLatest, modal.querySelector("#rel-modal-msg"), "Updating…", async () => {
          await api(`/releases/${r.id}`, {
            method: "PATCH",
            body: JSON.stringify({ isLatest: true }),
          });
          return `v${r.version} is now marked as latest.`;
        });
      });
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
const otpUi = { q: "", status: "active", page: 1, take: 25 };
const libraryUi = { q: "", kind: "", published: "all" };
const auditUi = { q: "", page: 1, take: 25 };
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
    clearAnchoredList(list);
  };

  const renderItems = (items) => {
    const open = items.filter((c) => !selected.has(c.id));
    if (!open.length) {
      list.innerHTML = `<li class="combo-empty">No more matches</li>`;
      list.hidden = false;
      showAnchoredList(input, list, 220);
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
    showAnchoredList(input, list, 220);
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
      showAnchoredList(input, list, 220);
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
  list.style.zIndex = "120";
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
      .map((d) => {
        const taken = opts.takenBy?.(d.id);
        const note = taken ? `<span class="doc-pick-note">${escHtml(taken.note)}</span>` : "";
        if (taken?.blocked) {
          return `<li role="option" aria-disabled="true" class="doc-pick-taken">${escHtml(labelOf(d))}${note}</li>`;
        }
        return `<li role="option" tabindex="-1" data-id="${escHtml(d.id)}" data-name="${escHtml(
          labelOf(d)
        )}">${escHtml(labelOf(d))}${note}</li>`;
      })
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
    if (e.target.closest(".doc-pick-taken")) e.preventDefault();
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
    el.innerHTML = `${pageHead("Pharma bind", "", "")}
      <p class="error">Only a Super admin can pin a product for doctor search.</p>`;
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
    id: `bind_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    brand: "",
    generic: "",
    company: "",
    targetMode: "all",
    doctorIds: [],
  });

  const toRule = (r) => ({
    id: r.id || "",
    brand: r.brand || "",
    generic: r.generic || "",
    company: r.company || "",
    targetMode: r.targetMode === "selected" ? "selected" : "all",
    doctorIds: [...(r.doctorIds || [])],
  });
  const toPayload = (r) => {
    const { id, ...rest } = toRule(r);
    return { ...(id ? { id } : {}), ...rest };
  };

  /** @type {Array<{id:string,brand:string,generic:string,company:string,targetMode:string,doctorIds:string[]}>} */
  let rules = Array.isArray(c.pharmaBindRules) ? c.pharmaBindRules.map(toRule) : [];

  /** Pre-resolve only already-selected doctors (never dump the full clinic). */
  const seedIds = [
    ...new Set([
      ...rules.flatMap((r) => r.doctorIds || []),
      ...spotlightsOf(c).flatMap((s) => s.doctorIds),
    ]),
  ];
  let doctorById = new Map();
  try {
    const resolved = await resolveDoctorsByIds(seedIds);
    doctorById = new Map(resolved.map((d) => [d.id, d]));
  } catch {
    doctorById = new Map();
  }

  const bindHint = t.autoSaveHint || "Changes save automatically — doctor web and desktop pick them up within a few seconds.";
  const editLabel = t.edit || "Edit";
  const doneLabel = t.done || "Done";
  const closeLabel = t.close || "Close";

  const targetSelectHtml = (attr, mode) => `<select ${attr}>
      <option value="all" ${mode === "all" ? "selected" : ""}>${escHtml(t.targetAll)}</option>
      <option value="selected" ${mode === "selected" ? "selected" : ""}>${escHtml(t.targetSelected)}</option>
    </select>`;

  /** Stays inside its <form>, so fields and dirty tracking keep working while it is hidden. */
  const bindModalHtml = (id, title, subtitle, bodyHtml, footHtml = "", statusHtml = "") => `
    <div id="${id}" class="admin-modal bind-modal" role="dialog" aria-modal="true" aria-labelledby="${id}-title" hidden>
      <div class="admin-modal-sheet is-wide" tabindex="-1">
        <header class="admin-modal-head">
          <div>
            <h3 id="${id}-title">${escHtml(title)}</h3>
            ${subtitle ? `<p class="muted small">${escHtml(subtitle)}</p>` : ""}
          </div>
          <button type="button" class="ghost" data-bind-close>${escHtml(closeLabel)}</button>
        </header>
        <div class="bind-modal-body">${bodyHtml}</div>
        <footer class="bind-modal-foot">
          ${footHtml}
          ${statusHtml}
          <button type="button" data-bind-close>${escHtml(doneLabel)}</button>
        </footer>
      </div>
    </div>`;

  el.innerHTML = `
    <section class="bind-hero">
      <div class="bind-hero-title">
        <h2>${escHtml(t.title)}</h2>
        ${infoTipHtml(`How to use ${t.title}`, escHtml(t.lede || "Pin a product so it appears higher in doctor search. Spotlight cards are ads on the doctor home. Search bind and spotlight are separate."))}
        <p class="bind-kicker">${escHtml(t.kicker)}</p>
      </div>
      <p class="bind-lede">${escHtml(t.lede)}</p>
    </section>
    <form id="pharma-bind-form" class="bind-shell">
      <div class="bind-panel">
        <div class="bind-toolbar">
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
          <input type="search" class="bind-filter-input" id="pharma-bind-filter" maxlength="80" autocomplete="off" spellcheck="false"
            aria-label="${escHtml(t.filterProducts || "Find a product")}"
            placeholder="${escHtml(t.filterProductsPh || "Search brand, generic, company, or doctor…")}" />
          <button type="button" id="pharma-add-rule">+ ${escHtml(t.addRule)}</button>
        </div>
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
        <div id="pharma-bind-rules" class="bind-card-grid" role="list" aria-label="${escHtml(t.stepProduct)}"></div>
        <p class="bind-filter-empty" id="pharma-bind-filter-empty" hidden></p>
        <footer class="bind-footer">
          <span id="pharma-bind-msg" class="bind-msg" role="status">${escHtml(bindHint)}</span>
          <span class="bind-filter-meta" id="pharma-bind-filter-meta"></span>
        </footer>
      </div>
      ${bindModalHtml(
        "pharma-rule-modal",
        "",
        "",
        "",
        `<button type="button" class="bind-remove-btn" data-remove-rule>${escHtml(t.removeRule)}</button>`,
        `<span class="bind-msg" data-rule-msg role="status"></span>`
      )}
    </form>

    ${spotlightSectionHtml({ t, escHtml, infoTipHtml, bindModalHtml }, c)}`;

  const form = document.getElementById("pharma-bind-form");
  const rulesHost = document.getElementById("pharma-bind-rules");
  const ruleModal = document.getElementById("pharma-rule-modal");
  const spotForm = document.getElementById("pharma-spotlight-form");
  const spotModal = document.getElementById("pharma-spotlight-modal");

  const setMsg = (nodes, text, isError = false) => {
    nodes.forEach((node) => {
      if (!node) return;
      node.textContent = text;
      node.classList.toggle("is-error", isError);
    });
  };
  const bindMsg = (text, isError) =>
    setMsg([form.querySelector("#pharma-bind-msg"), ruleModal.querySelector("[data-rule-msg]")], text, isError);

  // Saves run one after another, so a slower earlier request cannot overwrite a later one.
  let saveChain = Promise.resolve();
  let pendingSaves = 0;
  const markPending = (delta) => {
    pendingSaves = Math.max(0, pendingSaves + delta);
    el.dataset.bindSaving = pendingSaves ? "1" : "0";
  };
  const queueSave = (run) => {
    markPending(1);
    const next = saveChain.then(run);
    saveChain = next.catch(() => undefined).finally(() => markPending(-1));
    return next;
  };
  el.dataset.bindSaving = "0";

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

  /* ---------- Modal open / close ---------- */
  let openModal = null;
  let modalOpener = null;
  let modalClosed = null;
  const openListSelector = ".combo-list:not([hidden]), .doc-pick-list:not([hidden]), [data-doc-assigned]:not([hidden])";

  const hideModalLists = (modal) => {
    modal.querySelectorAll(openListSelector).forEach((list) => {
      list.hidden = true;
      clearAnchoredList(list);
      list.closest(".combo")?.classList.remove("is-open");
      list.closest(".doc-pick")?.querySelector("[data-doc-toggle]")?.setAttribute("aria-expanded", "false");
    });
  };

  const closeModal = () => {
    if (!openModal) return;
    const modal = openModal;
    const opener = modalOpener;
    const after = modalClosed;
    openModal = null;
    modalOpener = null;
    modalClosed = null;
    document.removeEventListener("keydown", onModalKey, true);
    hideModalLists(modal);
    modal.hidden = true;
    after?.();
    const target = typeof opener === "function" ? opener() : opener;
    target?.focus?.({ preventScroll: true });
  };

  function onModalKey(e) {
    if (!openModal?.isConnected) {
      document.removeEventListener("keydown", onModalKey, true);
      return;
    }
    // The folder picker and its own Escape handling sit above this modal.
    if (document.getElementById("spotlight-folder-modal")) return;
    if (e.key === "Escape") {
      if (openModal.querySelector(openListSelector)) {
        const ownLists = e.target.matches?.("input") &&
          e.target.closest(".combo, .doc-pick")?.querySelector(openListSelector);
        if (ownLists) return; // the field closes its own list
        e.preventDefault();
        hideModalLists(openModal);
        return;
      }
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.key === "Tab") {
      const items = [...openModal.querySelectorAll("button, input, select")].filter(
        (n) => !n.disabled && n.type !== "hidden" && n.offsetParent !== null
      );
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!openModal.contains(active) || (e.shiftKey && (active === first || active.classList.contains("admin-modal-sheet")))) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const showModal = (modal, opener, after) => {
    closeModal();
    openModal = modal;
    modalOpener = opener;
    modalClosed = after;
    modal.hidden = false;
    // Focus the sheet: focusing a catalog field would open its list at once.
    modal.querySelector(".admin-modal-sheet")?.focus({ preventScroll: true });
    document.addEventListener("keydown", onModalKey, true);
  };

  [ruleModal, spotModal].forEach((modal) => {
    let downOnBackdrop = false;
    modal.addEventListener("mousedown", (e) => {
      downOnBackdrop = e.target === modal;
    });
    modal.addEventListener("click", (e) => {
      if ((e.target === modal && downOnBackdrop) || e.target.closest("[data-bind-close]")) closeModal();
    });
  });

  /* ---------- Shared card helpers ---------- */
  const selectedDocs = (ids) =>
    (ids || []).map((id) => doctorById.get(id) || { id, fullName: `Doctor ${String(id).slice(0, 8)}…` });

  const rememberDocs = (docs) => {
    (docs || []).forEach((d) => {
      if (d?.id) doctorById.set(d.id, d);
    });
  };

  const docName = (d) => String(d.fullName || d.email || d.phone || "").trim();
  const doctorNames = (ids) => selectedDocs(ids).map(docName);

  const shortNames = (mode, ids) => {
    if (mode !== "selected" || !ids.length) return "";
    const names = doctorNames(ids);
    const extra = names.length - 2;
    return names.slice(0, 2).join(", ") + (extra > 0 ? ` +${extra}` : "");
  };

  const filterQuery = (id) =>
    String(document.getElementById(id)?.value || "")
      .trim()
      .toLowerCase();

  const assignedLabel = (mode, count) => {
    if (mode !== "selected") return t.assignedAll || "Assigned to all doctors";
    if (count === 1) return t.assignedOne || "Assigned to 1 doctor";
    return (t.assignedN || "Assigned to {n} doctors").replace("{n}", String(count));
  };

  const knownDoctorHit = (q) =>
    [...doctorById.values()].some((d) => docName(d).toLowerCase().includes(q));

  const matches = (q, fields, mode, ids) => {
    if (!q) return true;
    const hay = [
      ...fields,
      mode === "selected" ? t.targetSelected : t.targetAll,
      assignedLabel(mode, ids.length),
      ...(mode === "selected" ? doctorNames(ids) : []),
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q) || (mode === "all" && knownDoctorHit(q));
  };

  const previewLine = (r) =>
    t.previewLine
      .replace("{q}", r.generic || r.brand || "omeprazole")
      .replace("{brand}", r.brand || "Seclo");

  /* ---------- Products ---------- */
  const enabledBox = form.querySelector('input[name="pharmaBindEnabled"]');
  let bindSaveTimer = 0;
  let lastBindSaveKey = JSON.stringify({ enabled: c.pharmaBindEnabled === true, rules: rules.map(toPayload) });

  const persistBinds = () =>
    queueSave(async () => {
      const enabled = enabledBox.checked === true;
      const payload = rules.map(toPayload);
      if (enabled && !payload.length) {
        enabledBox.checked = false;
        bindMsg(t.needProduct || "Add at least one product, or turn off product binds.", true);
        return;
      }
      const saveKey = JSON.stringify({ enabled, rules: payload });
      if (saveKey === lastBindSaveKey) return;
      bindMsg(t.saving || "Saving…");
      try {
        const saved = await api("/org/controls", {
          method: "PUT",
          body: JSON.stringify({ pharmaBindEnabled: enabled, pharmaBindRules: payload }),
        });
        lastBindSaveKey = saveKey;
        c.pharmaBindEnabled = enabled;
        c.pharmaBindRules = saved?.pharmaBindRules || payload;
        bindMsg(
          t.savedLive || "Saved — doctor web and desktop apply this bind on the next search, without a refresh."
        );
      } catch (err) {
        bindMsg(err.message || "Save failed", true);
      }
    });

  const cancelBindTimer = () => {
    if (!bindSaveTimer) return false;
    window.clearTimeout(bindSaveTimer);
    bindSaveTimer = 0;
    markPending(-1);
    return true;
  };
  const scheduleBindSave = () => {
    cancelBindTimer();
    markPending(1);
    bindSaveTimer = window.setTimeout(() => {
      void persistBinds();
      cancelBindTimer();
    }, 280);
  };
  const flushBindSave = () => (cancelBindTimer() ? persistBinds() : saveChain);

  const ruleCardHtml = (r, index) => {
    const title = r.brand || r.generic || (t.ruleLabel || "Product {n}").replace("{n}", String(index + 1));
    const names = shortNames(r.targetMode, r.doctorIds);
    return `
      <article class="bind-card" role="listitem" data-rule-index="${index}">
        <div class="bind-card-top">
          <h3 class="bind-card-title" title="${escHtml(title)}">${escHtml(title)}</h3>
        </div>
        <p class="bind-card-sub" title="${escHtml(r.generic)}">${escHtml(r.generic || "—")}</p>
        <p class="bind-card-meta" title="${escHtml(r.company)}">${escHtml(r.company || t.anyCompany || "Any company")}</p>
        <p class="bind-rule-preview muted" title="${escHtml(previewLine(r))}">${escHtml(previewLine(r))}</p>
        <div class="bind-card-foot">
          <div class="bind-card-audience">
            <p class="bind-rule-count">${escHtml(assignedLabel(r.targetMode, r.doctorIds.length))}</p>
            ${names ? `<p class="bind-card-meta" title="${escHtml(doctorNames(r.doctorIds).join(", "))}">${escHtml(names)}</p>` : ""}
          </div>
          <button type="button" class="secondary bind-card-edit" data-edit-rule aria-label="${escHtml(`${editLabel}: ${title}`)}">${escHtml(editLabel)}</button>
        </div>
      </article>`;
  };

  const paintRules = () => {
    const q = filterQuery("pharma-bind-filter");
    const cards = rules
      .map((r, i) => (matches(q, [r.brand, r.generic, r.company], r.targetMode, r.doctorIds) ? ruleCardHtml(r, i) : ""))
      .filter(Boolean);
    rulesHost.innerHTML = cards.join("");
    rulesHost.hidden = !cards.length;
    rulesHost.classList.toggle("is-off", !enabledBox.checked);
    const meta = document.getElementById("pharma-bind-filter-meta");
    if (meta) {
      meta.textContent = (t.filterProductsMeta || "{shown} of {total} products")
        .replace("{shown}", String(cards.length))
        .replace("{total}", String(rules.length));
    }
    const empty = document.getElementById("pharma-bind-filter-empty");
    if (empty) {
      empty.hidden = cards.length > 0;
      empty.textContent = rules.length
        ? t.filterProductsEmpty || "No products match this search."
        : t.noProducts || "No products yet. Use Add product to pin the first one.";
    }
  };

  /** The product open in the modal: `index` is -1 until a new one is complete. */
  let editing = null;
  const removeBtn = ruleModal.querySelector("[data-remove-rule]");
  const ruleTitle = ruleModal.querySelector("#pharma-rule-modal-title");

  const ruleProblem = (r) => {
    if (!r.brand || !r.generic) return t.pickRequired;
    if (r.targetMode === "selected" && !r.doctorIds.length) {
      return t.needDoctors || "Select at least one doctor, or choose All doctors.";
    }
    return "";
  };

  const resetRemove = () => {
    removeBtn.dataset.confirm = "";
    removeBtn.textContent = t.removeRule;
    removeBtn.hidden = !editing || editing.index < 0;
  };

  const applyDraft = () => {
    if (!editing) return;
    const { draft } = editing;
    const previewEl = ruleModal.querySelector("[data-rule-preview]");
    if (previewEl) previewEl.textContent = previewLine(draft);
    const problem = ruleProblem(draft);
    editing.problem = problem;
    if (problem) {
      bindMsg(problem, true);
      return;
    }
    if (editing.index < 0) {
      rules.push(toRule(draft));
      editing.index = rules.length - 1;
      resetRemove();
    } else {
      rules[editing.index] = toRule(draft);
    }
    if (ruleModal.querySelector("[data-rule-msg]").classList.contains("is-error")) bindMsg(bindHint);
    // Picking from a list fires no input event; mark the view edited like typing does.
    form.dispatchEvent(new Event("input", { bubbles: true }));
    paintRules();
    scheduleBindSave();
  };

  const fieldHtml = (label, inner) => `<div class="field"><span>${escHtml(label)}</span>${inner}</div>`;

  const openRuleModal = (index) => {
    const opener = () =>
      rulesHost.querySelector(`[data-rule-index="${index}"] [data-edit-rule]`) ||
      document.getElementById("pharma-add-rule");
    const isNew = index < 0;
    const draft = isNew ? emptyRule() : toRule(rules[index]);
    editing = { index, draft, problem: "" };
    ruleTitle.textContent = isNew
      ? t.addRule
      : (t.editProduct || "Edit {name}").replace("{name}", draft.brand || draft.generic);
    resetRemove();
    setMsg([ruleModal.querySelector("[data-rule-msg]")], bindHint);

    const body = ruleModal.querySelector(".bind-modal-body");
    body.innerHTML = `
      <div class="bind-fields bind-fields-2">
        ${fieldHtml(t.brand, catalogComboHtml("brand", "brand", draft.brand, t.brandPh))}
        ${fieldHtml(t.generic, catalogComboHtml("generic", "generic", draft.generic, t.genericPh))}
        ${fieldHtml(t.company, catalogComboHtml("company", "company", draft.company, t.companyPh))}
        <label class="field"><span>${escHtml(t.target)}</span>${targetSelectHtml("data-rule-target", draft.targetMode)}</label>
      </div>
      <p class="bind-modal-preview"><span class="muted">${escHtml(t.preview)}:</span> <strong data-rule-preview>${escHtml(previewLine(draft))}</strong></p>
      <div class="bind-doctors" data-rule-doctors ${draft.targetMode === "selected" ? "" : "hidden"}>
        <span class="field-label">${escHtml(t.doctors)}</span>
        ${doctorSearchPickHtml("ruleDoctorIds", t.noDoctors, { ...pickCopy, searchHint: t.doctorsHint || pickCopy.searchHint })}
      </div>`;
    body.querySelector('[name="brand"]').setAttribute("aria-label", t.brand);
    body.querySelector('[name="generic"]').setAttribute("aria-label", t.generic);
    body.querySelector('[name="company"]').setAttribute("aria-label", t.company);

    const brandCombo = mountFacetCombo({
      wrap: body.querySelector('[data-combo="brand"]'),
      field: "brand",
      getFilters: () => ({}),
      initial: draft.brand,
      onPick: (v) => {
        if (v === draft.brand && draft.generic) return;
        draft.brand = v;
        draft.generic = "";
        draft.company = "";
        genericCombo.setValue("");
        companyCombo.setValue("");
        applyDraft();
      },
    });
    const genericCombo = mountFacetCombo({
      wrap: body.querySelector('[data-combo="generic"]'),
      field: "generic",
      getFilters: () => ({ brand: brandCombo.value }),
      initial: draft.generic,
      onPick: (v) => {
        if (v === draft.generic) return;
        draft.generic = v;
        draft.company = "";
        companyCombo.setValue("");
        applyDraft();
      },
    });
    const companyCombo = mountFacetCombo({
      wrap: body.querySelector('[data-combo="company"]'),
      field: "company",
      getFilters: () => ({ brand: brandCombo.value, generic: genericCombo.value }),
      initial: draft.company,
      onPick: (v) => {
        if (v === draft.company) return;
        draft.company = v;
        applyDraft();
      },
    });

    const doctorsEl = body.querySelector("[data-rule-doctors]");
    mountDoctorSearchPick(doctorsEl, {
      selected: selectedDocs(draft.doctorIds),
      nameAttr: "ruleDoctorIds",
      emptyMsg: t.noDoctors,
      onChange: (docs) => {
        rememberDocs(docs);
        draft.doctorIds = docs.map((d) => d.id);
        applyDraft();
      },
    });
    body.querySelector("[data-rule-target]").addEventListener("change", (e) => {
      draft.targetMode = e.target.value === "selected" ? "selected" : "all";
      doctorsEl.hidden = draft.targetMode !== "selected";
      applyDraft();
    });

    showModal(ruleModal, opener, async () => {
      const was = editing;
      editing = null;
      index = was.index;
      body.innerHTML = "";
      await flushBindSave();
      // A failed autosave is retried when the editor closes.
      await persistBinds();
      if (was.problem) {
        bindMsg(
          was.index < 0
            ? t.discardedNew || "The new product was incomplete, so it was not added."
            : t.discardedEdit || "Incomplete changes were discarded. The last saved version is kept.",
          true
        );
      }
    });
  };

  rulesHost.addEventListener("click", (e) => {
    const card = e.target.closest("[data-rule-index]");
    if (card) openRuleModal(Number(card.dataset.ruleIndex));
  });
  document.getElementById("pharma-bind-filter")?.addEventListener("input", paintRules);
  document.getElementById("pharma-add-rule")?.addEventListener("click", () => {
    const filter = document.getElementById("pharma-bind-filter");
    if (filter) filter.value = "";
    paintRules();
    openRuleModal(-1);
  });
  enabledBox.addEventListener("change", async () => {
    scheduleBindSave();
    await flushBindSave();
    paintRules();
  });

  removeBtn.addEventListener("click", () => {
    if (!editing || editing.index < 0) return;
    if (enabledBox.checked && rules.length <= 1) {
      bindMsg(t.needProduct || "Add at least one product, or turn off product binds.", true);
      return;
    }
    // Removes save at once, so ask for a second click.
    if (removeBtn.dataset.confirm !== "1") {
      removeBtn.dataset.confirm = "1";
      removeBtn.textContent = t.confirmRemove || "Click again to remove";
      return;
    }
    rules.splice(editing.index, 1);
    editing.index = -1;
    editing.problem = "";
    form.dispatchEvent(new Event("input", { bubbles: true }));
    paintRules();
    scheduleBindSave();
    closeModal();
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void persistBinds();
  });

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
      const bound = new Set(rules.filter((r) => !r.company || r.company.toLowerCase() === company).map(keyOf));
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
      const targetMode = targetEl.value === "selected" ? "selected" : "all";
      if (targetMode === "selected" && !doctors.length) {
        bindMsg(t.needDoctors || "Select at least one doctor, or choose All doctors.", true);
        return;
      }
      const kept = rules.filter((r) => r.brand || r.generic || r.company);
      const added = products
        .filter((p) => picked.has(keyOf(p)))
        .map((p) => ({ ...emptyRule(), brand: p.brand, generic: p.generic, company: combo.value, targetMode, doctorIds: targetMode === "selected" ? doctors.map((d) => d.id) : [] }));
      if (kept.length + added.length > 300) {
        bindMsg(t.sponsorTooMany, true);
        return;
      }
      rules = [...kept, ...added];
      picked.clear();
      paintRules();
      paint();
      scheduleBindSave();
    });
  };

  paintRules();
  mountSponsorPanel();

  mountSpotlights(
    {
      t, api, apiUpload, escHtml, sponsorImageSrc, spotlightImageFieldHtml, wireSpotlightImageField,
      pickCopy, doctorSearchPickHtml, mountDoctorSearchPick, selectedDocs, rememberDocs, doctorNames, shortNames,
      assignedLabel, matches, setMsg, queueSave, markPending, settled: () => saveChain, showModal, closeModal,
    },
    c
  );
}


/** Saves pending Super controls edits; resolves to false when they could not be saved. */
let flushControls = async () => true;
let warnUnsavedControls = () => {};

async function renderControls() {
  const el = document.getElementById("view-controls");
  if (!el) return;
  if (CLIENT_PACKAGE) {
    el.innerHTML = `${pageHead("Super controls", "", "")}
      <p class="muted">This page is not in the current client package. Use <strong>Pharma bind</strong> for partner placement.</p>`;
    return;
  }
  if (state.user.role !== "SUPER_ADMIN") {
    el.innerHTML = `${pageHead("Super controls", "", "")}
      <p class="error">Only a Super admin can change org-wide colors, feature locks, and search blocklists.</p>`;
    return;
  }
  const t = controlsCopy(state.lang);
  // A save started before leaving or switching language must land before the values are read again.
  await flushControls();
  const [c, scope] = await Promise.all([
    api("/org/controls"),
    api("/org/controls/scope-options").catch(() => ({ clinics: [], doctors: [] })),
  ]);
  el.dataset.bindSaving = "0";
  const scopeLocks = {
    clinics: { ...(c.featureScopeLocks?.clinics || {}) },
    doctors: { ...(c.featureScopeLocks?.doctors || {}) },
  };
  for (const bag of [scopeLocks.clinics, scopeLocks.doctors]) {
    for (const [id, locks] of Object.entries(bag)) bag[id] = { ...(locks || {}) };
  }
  const bannerVal = String(c.bannerMessage || "").replace(/"/g, "&quot;");
  const esc = (v) => String(v || "").replace(/"/g, "&quot;");
  const howTip = (label, text) => infoTipHtml(`${t.howTitle}: ${label}`, escapeHtml(text));
  const flag = (name, checked, label) =>
    `<label class="ctrl-flag"><input name="${name}" type="checkbox" ${checked ? "checked" : ""} /><span>${label}</span></label>`;
  const df = t.doctorFeatures.flags;
  const op = t.clinicOps.flags;

  el.innerHTML = `
    <div class="controls-page">
      <header class="controls-head">
        <div>
          <div class="rel-title"><h2>${t.title}</h2>${howTip(t.title, t.overallHow)}</div>
          <p class="muted small">${t.subtitle}</p>
        </div>
        <div class="controls-related">
          <span class="muted small">${t.also}</span>
          <button type="button" class="secondary ctrl-jump" data-jump="users">${t.usersLock}</button>
          <button type="button" class="secondary ctrl-jump" data-jump="medicines">${t.drugLock}</button>
          <button type="button" class="secondary ctrl-jump" data-jump="chambers">${t.chambers}</button>
        </div>
      </header>

      <form id="org-controls" class="controls-form" novalidate>
        <div class="controls-grid">
          <section class="ctrl-section">
            <header class="ctrl-section-head">
              <div class="rel-title"><h3>${t.appearance.title}</h3>${howTip(t.appearance.title, t.appearance.how)}</div>
              <p>${t.appearance.blurb}</p>
            </header>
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
              <div class="rel-title"><h3>${t.clinicStatus.title}</h3>${howTip(t.clinicStatus.title, t.clinicStatus.how)}</div>
              <p>${t.clinicStatus.blurb}</p>
            </header>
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

          <section class="ctrl-section">
            <header class="ctrl-section-head">
              <div class="rel-title"><h3>${t.doctorFeatures.title}</h3>${howTip(t.doctorFeatures.title, t.doctorFeatures.how)}</div>
              <p>${t.doctorFeatures.blurb}</p>
            </header>
            <div class="ctrl-flags">
              ${DOCTOR_FLAG_FIELDS.map((name) =>
                MIRROR_FLAGS.includes(name)
                  ? `<label class="ctrl-flag"><input type="checkbox" data-mirror="${name}" ${c[name] !== false ? "checked" : ""} /><span>${df[name]}</span></label>`
                  : flag(name, c[name] !== false, df[name])
              ).join("")}
            </div>
          </section>

          <section class="ctrl-section">
            <header class="ctrl-section-head">
              <div class="rel-title"><h3>${t.clinicOps.title}</h3>${howTip(t.clinicOps.title, t.clinicOps.how)}</div>
              <p>${t.clinicOps.blurb}</p>
            </header>
            <div class="ctrl-flags">
              ${CLINIC_OPS_FIELDS.map((name) => flag(name, c[name] !== false, op[name])).join("")}
            </div>
          </section>
          ${blocklistHtml(state.lang, t.clinicOps.blocklist, (text) => howTip(t.clinicOps.blocklist, text))}
        </div>

        <section class="ctrl-section ctrl-scope">
          <header class="ctrl-section-head">
            <div class="rel-title"><h3>${t.scopeLocks.title}</h3>${howTip(t.scopeLocks.title, t.scopeLocks.how)}</div>
            <p>${t.scopeLocks.blurb}</p>
          </header>
          <div class="ctrl-fields-2">
            <label class="field"><span>${t.scopeLocks.kind}</span>
              <select id="scope-kind">
                <option value="clinics">${t.scopeLocks.clinic}</option>
                <option value="doctors">${t.scopeLocks.doctor}</option>
              </select>
            </label>
            <label class="field"><span id="scope-pick-label">${t.scopeLocks.pickClinic}</span>
              <div class="combo scope-pick" id="scope-pick">
                <div class="combo-field">
                  <input id="scope-q" type="search" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="scope-list" placeholder="${escapeAttr(t.scopeLocks.searchClinic)}" />
                  <button type="button" class="combo-toggle" id="scope-toggle" aria-label="${escapeAttr(t.scopeLocks.openList)}">▾</button>
                </div>
                <ul class="combo-list" id="scope-list" role="listbox" hidden></ul>
                <input type="hidden" id="scope-id" value="" />
              </div>
            </label>
          </div>
          <div class="ctrl-flags" id="scope-flags"></div>
          <p class="muted small" id="scope-empty" hidden>${t.scopeLocks.none}</p>
        </section>

        <footer class="controls-save">
          <span id="controls-msg" class="bind-msg" role="status">${t.autoSaveHint}</span>
          <button type="button" class="secondary" id="controls-retry" hidden>${t.retry}</button>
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
  /* ---------- Autosave ---------- */
  const msg = form.querySelector("#controls-msg");
  const retry = form.querySelector("#controls-retry");
  const say = (text, isError = false) => {
    msg.textContent = text;
    msg.classList.toggle("is-error", isError);
  };
  const read = () => {
    const out = {};
    form.querySelectorAll("input[name]").forEach((inp) => {
      if (inp.type === "checkbox") out[inp.name] = inp.checked;
      else if (inp.type === "color") out[inp.name] = inp.value;
    });
    out.bannerMessage = form.elements.bannerMessage.value.trim();
    out.searchBlocklist = blocklist.value();
    out.featureScopeLocks = JSON.parse(JSON.stringify(scopeLocks));
    // Never guess a limit: an empty or out-of-range value is not saved.
    const max = Number(form.elements.maxRxLines.value);
    if (Number.isInteger(max) && max >= 1 && max <= 40) out.maxRxLines = max;
    return out;
  };

  const blocklist = mountBlocklist(form.querySelector("#ctrl-blocklist"), {
    api,
    controls: c,
    lang: state.lang,
    onChange: () => void flush(),
  });
  const saved = read();
  let chain = Promise.resolve();
  let timer = 0;
  let failure = "";
  const changes = (now) =>
    Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(saved[k])));

  /** Saves only what changed, one request at a time. Resolves to whether everything is saved. */
  const flush = () => {
    window.clearTimeout(timer);
    timer = 0;
    // Read now: the page may be rebuilt before this save runs.
    const now = read();
    const invalid = now.maxRxLines ? "" : t.maxRxInvalid;
    el.dataset.bindSaving = "1";
    const run = chain.then(async () => {
      const diff = changes(now);
      failure = "";
      if (Object.keys(diff).length) {
        say(t.saving);
        retry.hidden = true;
        try {
          // Spotlight and pharma bind fields are left out, so their stored values stay.
          await api("/org/controls", { method: "PUT", body: JSON.stringify(diff) });
          Object.assign(saved, diff);
          say(t.saved);
        } catch (err) {
          failure = err.message || "Save failed";
        }
      } else if (msg.textContent !== t.saved) {
        say(t.autoSaveHint);
      }
      retry.hidden = !failure;
      if (failure) say(`${t.saveFailed} ${failure}`, true);
      else if (invalid) say(invalid, true);
      return !failure && !invalid;
    });
    chain = run;
    void run.then(() => {
      if (chain === run && !timer && flushControls === flush) el.dataset.bindSaving = "0";
    });
    return run;
  };
  flushControls = flush;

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
    void flush();
  });

  form.addEventListener("change", (e) => {
    const inp = e.target;
    if (flushControls !== flush) return;
    // Autosave makes this instant for every clinic, so confirm before locking them.
    if (inp.name === "maintenanceMode" && inp.checked && !window.confirm(t.confirmMaintenance)) {
      inp.checked = false;
    }
    // Doctor features and Clinic ops show the same desk switches.
    const twin = inp.dataset?.mirror
      ? form.querySelector(`input[name="${inp.dataset.mirror}"]`)
      : inp.name
        ? form.querySelector(`input[data-mirror="${inp.name}"]`)
        : null;
    if (twin) twin.checked = inp.checked;
    if (inp.dataset?.scopeFeat) {
      const kind = form.querySelector("#scope-kind")?.value === "doctors" ? "doctors" : "clinics";
      const id = form.querySelector("#scope-id")?.value || "";
      if (id) {
        const bag = scopeLocks[kind];
        const next = { ...(bag[id] || {}) };
        if (inp.checked) delete next[inp.dataset.scopeFeat];
        else next[inp.dataset.scopeFeat] = false;
        if (Object.keys(next).length) bag[id] = next;
        else delete bag[id];
      }
    }
    void flush();
  });
  const scopePick = form.querySelector("#scope-pick");
  const scopeQuery = form.querySelector("#scope-q");
  const scopeList = form.querySelector("#scope-list");
  const scopeToggle = form.querySelector("#scope-toggle");
  const clinicNames = new Map((scope.clinics || []).map((row) => [row.id, row.name || row.id]));
  const scopeRows = () => {
    const kind = form.querySelector("#scope-kind")?.value === "doctors" ? "doctors" : "clinics";
    return kind === "doctors" ? scope.doctors || [] : scope.clinics || [];
  };
  const scopeLabel = (kind, row) => (kind === "doctors" ? row.fullName || row.id : row.name || row.id);
  const scopeMeta = (kind, row) => (kind === "doctors" ? clinicNames.get(row.clinicId) || "" : "");
  const scopeMatches = (kind, rows, query) => {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => `${scopeLabel(kind, row)} ${scopeMeta(kind, row)}`.toLowerCase().includes(q));
  };
  const hideScopeList = () => {
    if (!scopeList || !scopePick) return;
    scopeList.hidden = true;
    scopeList.innerHTML = "";
    scopePick.classList.remove("is-open");
    scopeQuery?.setAttribute("aria-expanded", "false");
    clearAnchoredList(scopeList);
  };
  const showScopeList = (query) => {
    if (!scopeList || !scopePick || !scopeQuery) return;
    const kind = form.querySelector("#scope-kind")?.value === "doctors" ? "doctors" : "clinics";
    const rows = scopeRows();
    const selected = form.querySelector("#scope-id")?.value || "";
    const matches = scopeMatches(kind, rows, query);
    if (!rows.length) {
      hideScopeList();
      return;
    }
    scopeList.innerHTML = matches.length
      ? matches
          .map((row) => {
            const meta = scopeMeta(kind, row);
            return `<li role="option" tabindex="-1" data-id="${escapeAttr(row.id)}" data-value="${escapeAttr(row.id)}" aria-selected="${row.id === selected ? "true" : "false"}">${escapeHtml(scopeLabel(kind, row))}${
              meta ? `<span class="combo-meta">${escapeHtml(meta)}</span>` : ""
            }</li>`;
          })
          .join("")
      : `<li class="combo-empty">${escapeHtml(kind === "doctors" ? t.scopeLocks.noMatchDoctor : t.scopeLocks.noMatchClinic)}</li>`;
    scopeList.hidden = false;
    scopePick.classList.add("is-open");
    scopeQuery.setAttribute("aria-expanded", "true");
    showAnchoredList(scopePick, scopeList, 240);
  };
  const paintScope = () => {
    const kindEl = form.querySelector("#scope-kind");
    const idEl = form.querySelector("#scope-id");
    const flagsEl = form.querySelector("#scope-flags");
    const emptyEl = form.querySelector("#scope-empty");
    const labelEl = form.querySelector("#scope-pick-label");
    if (!kindEl || !idEl || !flagsEl) return;
    const kind = kindEl.value === "doctors" ? "doctors" : "clinics";
    const rows = kind === "doctors" ? scope.doctors || [] : scope.clinics || [];
    if (labelEl) labelEl.textContent = kind === "doctors" ? t.scopeLocks.pickDoctor : t.scopeLocks.pickClinic;
    if (scopeQuery) {
      scopeQuery.placeholder = kind === "doctors" ? t.scopeLocks.searchDoctor : t.scopeLocks.searchClinic;
      scopeQuery.disabled = rows.length === 0;
    }
    if (scopeToggle) scopeToggle.disabled = rows.length === 0;
    const keep = idEl.value;
    const chosen = (keep && rows.find((row) => row.id === keep)) || rows[0] || null;
    idEl.value = chosen?.id || "";
    if (scopeQuery) scopeQuery.value = chosen ? scopeLabel(kind, chosen) : "";
    hideScopeList();
    const id = idEl.value;
    const locked = (id && scopeLocks[kind][id]) || {};
    flagsEl.innerHTML = rows.length
      ? SCOPE_FLAGS.map(({ key, field }) => {
          const orgOn = c[field] !== false;
          const on = orgOn && locked[key] !== false;
          return `<label class="ctrl-flag"><input type="checkbox" data-scope-feat="${key}" ${on ? "checked" : ""} ${orgOn ? "" : "disabled"} /><span>${df[field] || PLAN_FEATURE_LABELS[key] || key}</span></label>`;
        }).join("")
      : "";
    if (emptyEl) emptyEl.hidden = rows.length > 0;
  };
  const chooseScope = (id) => {
    const idEl = form.querySelector("#scope-id");
    if (!idEl || !id) return;
    idEl.value = id;
    if (scopeQuery) {
      const kind = form.querySelector("#scope-kind")?.value === "doctors" ? "doctors" : "clinics";
      const row = scopeRows().find((item) => item.id === id);
      scopeQuery.value = row ? scopeLabel(kind, row) : "";
    }
    paintScope();
  };
  form.querySelector("#scope-kind")?.addEventListener("change", paintScope);
  const openScopeSearch = () => {
    if (!scopeQuery || scopeQuery.disabled) return;
    scopeQuery.select();
    showScopeList("");
  };
  scopeQuery?.addEventListener("focus", openScopeSearch);
  scopeQuery?.addEventListener("click", openScopeSearch);
  scopeQuery?.addEventListener("input", () => showScopeList(scopeQuery.value));
  scopeQuery?.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      paintScope();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (scopeList?.hidden) {
        const kind = form.querySelector("#scope-kind")?.value === "doctors" ? "doctors" : "clinics";
        const chosen = scopeRows().find((row) => row.id === form.querySelector("#scope-id")?.value);
        const showingChoice = chosen && scopeQuery.value === scopeLabel(kind, chosen);
        showScopeList(showingChoice ? "" : scopeQuery.value);
      }
      scopeList?.querySelector("li[data-id]")?.focus();
      return;
    }
    if (e.key === "Enter") {
      const first = scopeList && !scopeList.hidden ? scopeList.querySelector("li[data-id]") : null;
      if (!first) return;
      e.preventDefault();
      chooseScope(first.dataset.id);
    }
  });
  scopeToggle?.addEventListener("mousedown", (e) => {
    e.preventDefault();
    if (scopeList && !scopeList.hidden) {
      paintScope();
      return;
    }
    scopeQuery?.focus();
    showScopeList("");
  });
  scopeList?.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-id]");
    if (!li) return;
    e.preventDefault();
    chooseScope(li.dataset.id);
  });
  scopeList?.addEventListener("keydown", (e) => {
    const items = [...(scopeList.querySelectorAll("li[data-id]") || [])];
    const at = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[Math.min(items.length - 1, at + 1)]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (at <= 0) scopeQuery?.focus();
      else items[at - 1]?.focus();
    } else if (e.key === "Enter" && document.activeElement?.dataset?.id) {
      e.preventDefault();
      chooseScope(document.activeElement.dataset.id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      paintScope();
      scopeQuery?.focus();
    }
  });
  scopeQuery?.addEventListener("blur", () => {
    window.setTimeout(() => {
      if (scopePick?.contains(document.activeElement)) return;
      paintScope();
    }, 140);
  });
  paintScope();
  // Typed text waits for Enter or leaving the field.
  form.addEventListener("input", (e) => {
    if (e.target.type === "color") {
      window.clearTimeout(timer);
      el.dataset.bindSaving = "1";
      timer = window.setTimeout(flush, 400);
    } else if (e.target.name && e.target.type !== "checkbox") {
      say(t.pendingText);
    }
  });
  form.addEventListener("focusout", (e) => {
    if (flushControls === flush && e.target.matches?.('input[name]:not([type="checkbox"]):not([type="color"])')) void flush();
  });
  form.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.matches?.("input[name]")) return;
    e.preventDefault();
    void flush();
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void flush();
  });
  retry.addEventListener("click", () => void flush());

  window.removeEventListener("beforeunload", warnUnsavedControls);
  warnUnsavedControls = (e) => {
    if (flushControls !== flush) return;
    if (failure || el.dataset.bindSaving === "1" || Object.keys(changes(read())).length) {
      void flush();
      e.preventDefault();
      e.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", warnUnsavedControls);

  // Every nav click saves pending changes first.
  el.querySelectorAll(".ctrl-jump").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelector(`aside .nav[data-view="${btn.dataset.jump}"]`)?.click();
    });
  });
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
  el.querySelectorAll(".dash-jump").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelector(`aside .nav[data-view="${btn.dataset.jump}"]`)?.click();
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

function companyCtx() {
  return {
    api,
    escHtml,
    user: state.user,
    openModal: openAdminModal,
    closeModal: closeAdminModal,
    infoTipHtml,
    pageHead,
  };
}

async function renderDashboard() {
  if (isCompanyRole(state.user?.role)) {
    await renderCompanyHome(companyCtx());
    return;
  }
  const el = document.getElementById("view-dashboard");
  const days = dashboardUi.rxDays;
  const canCompany = companyViewsFor(state.user).includes("company-work");
  const [ops, medStats, prescriptions, companySummary] = await Promise.all([
    api("/ops/summary").catch(() => null),
    api("/medicines/stats"),
    api(`/prescriptions?days=${days}&take=2000`).catch(() => []),
    canCompany ? api("/company/summary").catch(() => null) : Promise.resolve(null),
  ]);
  const systems = Array.isArray(medStats) ? medStats : [];
  const medTotal = systems.reduce((n, s) => n + (s._count?._all || 0), 0);
  const c = ops?.counts || {};
  const rxRows = Array.isArray(prescriptions) ? prescriptions : [];
  const showClinicStatus = !ops?.production;
  el.innerHTML = `
    <div class="dash-page">
      ${pageHead(
        "Dashboard",
        "A quick look at people, chambers, medicines, and today's prescriptions.",
        "The numbers at the top are clinic totals. Hover Medicines to see catalogue groups. Company work sits below when your job includes the doctor journey. Use the left menu to open a page."
      )}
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
          <p class="hint">Two devices saved different copies of the same record. Open Sync conflicts to mark it seen or closed.</p>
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
          <p class="hint">Super admin sets search ranking on Medicine catalog. This dashboard only shows catalogue counts.</p>
        </article>
      </div>
      ${
        companySummary
          ? `<div class="card dash-company">
        <div class="bar">
          <h3>Company work ${infoTipHtml("Company work on the dashboard", "These counts are for the doctor journey. Open Doctor journey to work a record. Today's calls lists who needs a call.")}</h3>
          <button type="button" class="secondary dash-jump" data-jump="company-work">Open journey</button>
        </div>
        <p>Calls due: <strong>${companySummary.dueCalls || 0}</strong>. Open tickets: <strong>${companySummary.openTickets || 0}</strong>. Leads: <strong>${companySummary.counts?.LEAD || 0}</strong>. Trials: <strong>${companySummary.counts?.TRIAL || 0}</strong>.</p>
      </div>`
          : ""
      }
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
            <p class="muted small" style="margin:6px 0 0">Today's list is shown first. Use Filter for 3, 7, or 15 days, or 1 month. Scroll for the rest of the day.</p>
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
    el.innerHTML = `${pageHead("Users", "", "")}<p class="error">${escHtml(err.message)}</p>`;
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
    !clinicAdmin && (canSuper || state.user.role === "ADMIN") ? ["SALES", "Sales"] : null,
    !clinicAdmin && (canSuper || state.user.role === "ADMIN") ? ["AGENT", "Agent"] : null,
    !clinicAdmin && (canSuper || state.user.role === "ADMIN") ? ["CALL_CENTER", "Call center"] : null,
    !clinicAdmin && (canSuper || state.user.role === "ADMIN") ? ["SUPPORT", "Support"] : null,
    !clinicAdmin && (canSuper || state.user.role === "ADMIN") ? ["ANALYTICS", "Analytics"] : null,
    !clinicAdmin && (canSuper || state.user.role === "ADMIN") ? ["BILLING", "Billing"] : null,
  ].filter(Boolean);

  el.innerHTML = `
    ${pageHead(
      "Users",
      "Find a person, then lock the account, set a password, or assign chambers.",
      "Lock stops sign-in until you Unlock. Password sets a new login password. Doctors and assistants need at least one chamber. Company staff such as Sales belong on Company staff, not on a clinic doctor account."
    )}

    <div class="card list-panel">
      <div class="panel-head">
        <h3>Directory ${infoTipHtml("Using the directory", "Search by name, email, or phone. Lock blocks login until you unlock. Password sets a new login password. Assign chambers for doctors and assistants.")}</h3>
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
              <td><span class="badge">${escHtml(roleLabel(u.role))}</span></td>
              <td class="small" title="${escHtml(chamberList.map((c) => c.name).join(", "))}">${escHtml(names)}</td>
              <td>${escHtml(u.email || "—")}<br/><span class="muted small">${escHtml(u.phone || "")}</span></td>
              <td>${u.isActive ? '<span class="badge ok">Active</span>' : '<span class="badge bad">Locked</span>'}</td>
              <td class="row-actions">
                <button type="button" class="secondary" data-toggle="${escHtml(u.id)}" data-active="${u.isActive}" ${
                  self ? 'disabled title="You cannot lock your own account"' : ""
                } title="${u.isActive ? "Block this person from signing in" : "Allow sign-in again"}">${u.isActive ? "Lock" : "Unlock"}</button>
                <button type="button" class="secondary" data-password="${escHtml(u.id)}" data-name="${escHtml(
                  u.fullName
                )}" ${self ? 'disabled title="Use your own password reset flow"' : ""}>Password</button>
                ${
                  u.role === "DOCTOR" || u.role === "ASSISTANT"
                    ? `<button type="button" class="secondary" data-assign="${escHtml(
                        u.id
                      )}" data-name="${escHtml(u.fullName)}" data-chambers="${chamberPayload}">Chambers</button>`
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
    <details class="card module-create" id="create-user-panel">
      <summary>Create user</summary>
      <form id="create-user" class="form-stack">
        <div class="panel-head">
          <h3>New account ${infoTipHtml("Creating an account", "Name and role are required. Add an email or phone so they can sign in. Leave the password blank if they will use a login code. Doctors and assistants must have at least one chamber.")}</h3>
        </div>
        <div class="form-grid form-grid-4">
          <label><span>Name</span><input name="fullName" required autocomplete="name" /></label>
          <label><span>Email</span><input name="email" type="email" autocomplete="off" /></label>
          <label><span>Phone</span><input name="phone" inputmode="tel" autocomplete="off" /></label>
          <label><span>Password (optional)</span><input name="password" type="password" minlength="6" autocomplete="new-password" placeholder="Leave blank to use a login code" /></label>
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
    </details>`;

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
    btn.addEventListener("click", () => {
      const name = btn.dataset.name || "user";
      const modal = openAdminModal({
        title: `Set password — ${name}`,
        subtitle: "They can sign in with this password. Use at least 6 characters.",
        bodyHtml: `
          <form id="user-password-form" class="form-stack">
            <label><span>New password</span><input name="password" type="password" minlength="6" autocomplete="new-password" required /></label>
            <label><span>Confirm password</span><input name="confirm" type="password" minlength="6" autocomplete="new-password" required /></label>
            <div class="panel-actions">
              <button type="submit">Save password</button>
              <button type="button" class="secondary" data-admin-modal-close>Cancel</button>
              <p id="user-password-msg" class="muted small" role="status"></p>
            </div>
          </form>`,
      });
      modal.returnFocus = btn;
      const form = modal.querySelector("#user-password-form");
      const msg = modal.querySelector("#user-password-msg");
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const trimmed = String(fd.get("password") || "").trim();
        const again = String(fd.get("confirm") || "").trim();
        if (trimmed.length < 6) {
          msg.classList.add("error");
          msg.textContent = "Password must be at least 6 characters.";
          return;
        }
        if (again !== trimmed) {
          msg.classList.add("error");
          msg.textContent = "Passwords do not match.";
          return;
        }
        const saveBtn = form.querySelector('button[type="submit"]');
        saveBtn.disabled = true;
        msg.classList.remove("error");
        msg.textContent = "Saving…";
        try {
          await api(`/users/${btn.dataset.password}`, {
            method: "PATCH",
            body: JSON.stringify({ password: trimmed }),
          });
          closeAdminModal();
        } catch (err) {
          msg.classList.add("error");
          msg.textContent = err.message || "Could not save the password.";
          saveBtn.disabled = false;
        }
      });
    });
  });

  el.querySelectorAll("[data-assign]").forEach((btn) => {
    btn.addEventListener("click", () => {
      let selected = [];
      try {
        selected = JSON.parse(btn.dataset.chambers || "[]");
      } catch {
        selected = [];
      }
      const modal = openAdminModal({
        title: `Assign chambers — ${btn.dataset.name || ""}`,
        subtitle: "Search to add or remove chambers. Save replaces the full assignment.",
        wide: true,
        bodyHtml: `
          ${chamberPickerHtml("assign")}
          <div class="panel-actions" style="margin-top:14px">
            <button type="button" id="save-assign">Save assignment</button>
            <button type="button" class="secondary" data-admin-modal-close>Cancel</button>
            <p id="assign-msg" class="muted small" role="status"></p>
          </div>`,
      });
      modal.returnFocus = btn;
      const assignPick = mountChamberMultiSelect(
        modal.querySelector('[data-chamber-pick="assign"]'),
        selected
      );
      modal.querySelector("#save-assign").onclick = async () => {
        const saveBtn = modal.querySelector("#save-assign");
        const msg = modal.querySelector("#assign-msg");
        saveBtn.disabled = true;
        msg.classList.remove("error");
        msg.textContent = "";
        try {
          const chamberIds = assignPick.getIds();
          if (!chamberIds.length) {
            msg.classList.add("error");
            msg.textContent = "Doctors and assistants must keep at least one chamber.";
            saveBtn.disabled = false;
            return;
          }
          await api(`/users/${btn.dataset.assign}`, {
            method: "PATCH",
            body: JSON.stringify({ chamberIds }),
          });
          closeAdminModal();
          await renderUsers();
        } catch (err) {
          msg.classList.add("error");
          msg.textContent = err.message || "Could not save the chambers.";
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
    ${pageHead(
      "Chambers",
      "Search by chamber, doctor, clinic, address, or phone.",
      "Several chambers can share the name Default chamber. The clinic and doctor columns tell them apart. If a doctor allows location, the app can switch to the nearest chamber. Add the map location and how far away still counts as this chamber."
    )}
    ${
      notify
        ? `<p class="muted">${escHtml(plainMessagingStatus(notify))}</p>`
        : ""
    }
    <div class="card list-panel">
      <form id="chambers-filter" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escHtml(chambersUi.q)}" placeholder="Chamber, doctor, clinic, address, phone…" />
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
          <thead><tr><th>Name</th><th>Clinic</th><th>Doctors</th><th>Address</th><th>Map location</th><th>Fee</th><th>Pad</th><th>Active</th><th></th></tr></thead>
          <tbody>
            ${
              chambers.length
                ? chambers
                    .map(
                      (c) => `<tr data-id="${escHtml(c.id)}">
              <td>${escHtml(c.name)}</td>
              <td class="small">${escHtml((c.clinics || []).map((clinic) => clinic.name).join(", ") || "—")}</td>
              <td class="small">${escHtml((c.doctors || []).map((doctor) => doctor.fullName).join(", ") || "—")}</td>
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
                <button type="button" class="edit-chamber secondary" data-id="${escHtml(c.id)}">Edit</button>
                <button type="button" class="print-chamber secondary" data-id="${escHtml(c.id)}">Print profile</button>
              </div></td>
            </tr>`
                    )
                    .join("")
                : `<tr><td colspan="9" class="muted">No chambers match this search.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${pagerHtml({ ...page, idPrefix: "chambers-bottom" })}
    </div>
    <details class="card module-create" id="create-chamber-panel">
      <summary>Add chamber</summary>
      <form id="create-chamber" class="form-stack">
        <div class="panel-head">
          <h3>New chamber ${infoTipHtml("Adding a chamber", "Name is required. Map location is optional. Add it when you want the app to switch to the nearest chamber automatically.")}</h3>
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
    </details>`;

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
      if (c) {
        void openChamberPrint(
          { api, escHtml, openModal: openAdminModal, closeModal: closeAdminModal },
          c
        );
      }
    });
  });

  el.querySelectorAll(".edit-chamber").forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = chambers.find((x) => x.id === btn.dataset.id);
      if (!c) return;
      const modal = openAdminModal({
        title: `Edit — ${c.name}`,
        subtitle: "Change the name, address, fee, printed pad, and the map pin used for automatic chamber switching.",
        wide: true,
        bodyHtml: `
        <form id="patch-chamber" class="form-grid form-grid-4">
          <label><span>Name</span><input name="name" required value="${escHtml(c.name)}" /></label>
          <label><span>Address</span><input name="address" value="${escHtml(c.address || "")}" /></label>
          <label><span>Visit fee (BDT)</span><input name="feeBdt" type="number" min="0" value="${c.feeBdt ?? ""}" /></label>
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
            <button type="button" class="secondary" data-admin-modal-close>Cancel</button>
            <p id="chamber-edit-msg" class="muted small" role="status"></p>
          </div>
        </form>`,
      });
      modal.returnFocus = btn;
      modal.querySelector("#patch-chamber").addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const latRaw = String(fd.get("latitude") || "").trim();
        const lonRaw = String(fd.get("longitude") || "").trim();
        const radRaw = String(fd.get("geoRadiusM") || "").trim();
        const saveBtn = ev.target.querySelector('button[type="submit"]');
        const msg = modal.querySelector("#chamber-edit-msg");
        saveBtn.disabled = true;
        msg.classList.remove("error");
        msg.textContent = "Saving…";
        try {
          await api(`/chambers/${c.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              name: String(fd.get("name") || "").trim() || c.name,
              address: String(fd.get("address") || ""),
              feeBdt: String(fd.get("feeBdt") || "").trim() ? Number(fd.get("feeBdt")) : undefined,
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
          closeAdminModal();
          await renderChambers();
        } catch (err) {
          msg.classList.add("error");
          msg.textContent = err.message || "Could not save the chamber.";
          saveBtn.disabled = false;
        }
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
    el.innerHTML = `${pageHead("Medicine catalog", "", "")}<p class="error">${escHtml(err.message)}</p>`;
    return;
  }
  medicinesUi.page = page.page;

  el.innerHTML = `
    ${pageHead(
      "Medicine catalog",
      isSuper
        ? "Search a medicine, then change how high it appears in doctor search."
        : "Browse the catalog. Only a Super admin can change ranking or hide a medicine.",
      isSuper
        ? "A higher search boost shows first. Hide removes the medicine from doctor search. Update the catalog from DGDA adds new official medicines and keeps your ranking."
        : "You can search and read the catalog. Ranking, hide, and DGDA update stay with Super admin."
    )}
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
          ? `<details class="module-create med-catalog-update">
              <summary>Update the catalog from DGDA</summary>
              <div class="panel-actions" style="margin:0">
                <button type="button" id="dgda-sync" class="secondary">Scan official DGDA register</button>
                <button type="button" id="dgda-sync-pack" class="ghost">Sync local pack only</button>
                <span id="dgda-sync-msg" class="muted small">Adds new medicines from the official register. ${infoTipHtml("DGDA update", "This adds new medicines. Search boost, order, and hidden medicines stay as they are. It also runs once a day.")}</span>
              </div>
            </details>`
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
              <th class="num" title="Higher number shows this medicine sooner in doctor search">Boost</th>
              <th class="num" title="Lower number shows this medicine first when boosts are equal">Order</th>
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
  if (otpUi.status && otpUi.status !== "all") params.set("status", otpUi.status);
  const page = asPage(await api(`/auth/otp/logs?${params}`), otpUi.take);
  otpUi.page = page.page;
  const rows = page.items;
  el.innerHTML = `
    ${pageHead(
      "Login code help",
      "Search the person, then read an Active code and tell them that number.",
      "Used or expired codes will not sign them in. Ask them to request a new code if none is Active. A clinic admin sees only the last two digits."
    )}
    <div class="card list-panel">
      <form id="otp-search" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escHtml(otpUi.q)}" placeholder="Phone, email, name, or code" />
        </label>
        <label><span>Show</span>
          <select name="status">
            <option value="active" ${otpUi.status === "active" ? "selected" : ""}>Active codes</option>
            <option value="used" ${otpUi.status === "used" ? "selected" : ""}>Used</option>
            <option value="expired" ${otpUi.status === "expired" ? "selected" : ""}>Expired</option>
            <option value="all" ${otpUi.status === "all" ? "selected" : ""}>All</option>
          </select>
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
          <button type="button" class="secondary" id="otp-filter-reset">Reset</button>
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
                    ? '<span class="badge">Used</span>'
                    : r.active
                      ? '<span class="badge ok">Active</span>'
                      : r.expired
                        ? '<span class="badge bad">Expired</span>'
                        : "—";
                  return `<tr class="${r.active ? "is-active-otp" : ""}">
                    <td>${new Date(r.createdAt).toLocaleString()}</td>
                    <td>
                      <div>${escapeHtml(r.recipientName || "—")} <span class="muted small">${escapeHtml(roleLabel(r.role) || "")}</span></div>
                      <div class="muted small">${escapeHtml(r.phone || "—")}</div>
                      <div class="muted small">${escapeHtml(r.email || "no email")}</div>
                    </td>
                    <td><code class="otp-code">${escapeHtml(r.code)}</code></td>
                    <td class="small">${channels}</td>
                    <td>${status}</td>
                  </tr>`;
                })
                .join("")
            : `<tr><td colspan="5" class="muted">${
                otpUi.status === "active"
                  ? "No active login code right now. Ask them to request a new code, or switch Show to All."
                  : "No login codes match this search."
              }</td></tr>`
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
    otpUi.status = String(fd.get("status") || "active");
    otpUi.take = Number(fd.get("take") || 25) || 25;
    otpUi.page = 1;
    await renderOtpLogs();
  });
  document.getElementById("otp-filter-reset")?.addEventListener("click", async () => {
    otpUi.q = "";
    otpUi.status = "active";
    otpUi.page = 1;
    otpUi.take = 25;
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

const LIBRARY_KINDS = [
  ["GUIDELINE", "Guideline"],
  ["ANATOMY", "Anatomy"],
  ["CASE_STUDY", "Case study"],
  ["JOURNAL", "Journal"],
  ["HOWTO", "How-to"],
];

function libraryKindLabel(kind) {
  return LIBRARY_KINDS.find(([value]) => value === kind)?.[1] || kind || "—";
}

function libraryFormHtml(editing, formId = "lib-form") {
  const meta = editing?.meta && typeof editing.meta === "object" ? editing.meta : {};
  const kindOptions = LIBRARY_KINDS.map(
    ([value, label]) =>
      `<option value="${value}" ${editing?.kind === value ? "selected" : ""}>${label}</option>`
  ).join("");
  return `
      <form id="${formId}" class="stack" data-edit-id="${editing ? escHtml(editing.id) : ""}">
        <div class="row">
          <label><span>Kind</span>
            <select name="kind" required>
              ${kindOptions}
            </select>
          </label>
          <label><span>Title</span><input name="title" required placeholder="e.g. Hypertension quick start" value="${escHtml(editing?.title || "")}" /></label>
          <label><span>Cover accent</span><input name="coverAccent" type="color" value="${escHtml(editing?.coverAccent || "#0b5f4b")}" /></label>
        </div>
        <label><span>Summary</span><input name="summary" required placeholder="One-line teaser for the card" value="${escHtml(editing?.summary || "")}" /></label>
        <label><span>Body</span><textarea name="body" rows="8" required placeholder="# Heading&#10;&#10;> Callout quote&#10;&#10;![caption](/library/figure.svg)&#10;&#10;- bullet">${escapeHtml(editing?.body || "")}</textarea></label>
        <div class="row">
          <label><span>Hero image URL</span><input name="heroImage" placeholder="/library/cover-….svg or https://…" value="${escHtml(meta.heroImage || "")}" /></label>
          <label><span>Key points ( | separated)</span><input name="keyPoints" placeholder="Confirm cuff | Recheck in 2–4 weeks" value="${escHtml(Array.isArray(meta.keyPoints) ? meta.keyPoints.join(" | ") : "")}" /></label>
          <label><span>Read minutes</span><input name="readingMinutes" type="number" min="1" placeholder="4" value="${meta.readingMinutes || ""}" /></label>
        </div>
        <div class="row">
          <label><span>Tags (comma)</span><input name="tags" placeholder="hypertension, guideline" value="${escHtml((editing?.tags || []).join(", "))}" /></label>
          <label><span>Optional PDF / source URL</span><input name="sourceUrl" placeholder="https://… (optional)" value="${escHtml(editing?.sourceUrl || "")}" /></label>
          <label><span>Author</span><input name="author" placeholder="Case / journal author" value="${escHtml(meta.author || "")}" /></label>
          <label><span>Source label</span><input name="sourceLabel" placeholder="Journal or pack name" value="${escHtml(meta.source || "")}" /></label>
        </div>
        <div class="row">
          <label><span>3D kit (anatomy)</span>
            <select name="modelKit">
              <option value="">—</option>
              ${["heart", "coronary", "lungs", "abdomen", "brain", "body", "cardiovascular", "respiratory", "digestive", "nervous", "musculoskeletal", "urinary", "endocrine", "genital", "integumentary", "atlas"]
                .map(
                  (kit) =>
                    `<option value="${kit}" ${meta.modelKit === kit ? "selected" : ""}>${kit === "body" ? "body overview" : kit === "atlas" ? "full atlas search" : kit}</option>`
                )
                .join("")}
            </select>
          </label>
          <label><span>Sort</span><input name="sortOrder" type="number" value="${editing?.sortOrder ?? 100}" /></label>
          <label class="field field-check">
            <span>Published</span>
            <span class="field-check-control">
              <input name="published" type="checkbox" ${editing ? (editing.published ? "checked" : "") : "checked"} />
            </span>
          </label>
        </div>
        <div class="panel-actions">
          <button type="submit">${editing ? "Save changes" : "Publish article"}</button>
          ${editing ? '<button type="button" class="secondary" data-admin-modal-close>Cancel</button>' : ""}
        </div>
        <p class="error lib-form-error" hidden></p>
      </form>`;
}

async function saveLibraryForm(form) {
  const errEl = form.querySelector(".lib-form-error");
  errEl.hidden = true;
  const fd = new FormData(form);
  const tags = String(fd.get("tags") || "")
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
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
  const payload = {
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
  };
  const editId = form.dataset.editId;
  if (editId) {
    await api(`/library/${editId}`, { method: "PATCH", body: JSON.stringify(payload) });
  } else {
    await api("/library", { method: "POST", body: JSON.stringify(payload) });
  }
}

function openLibraryEditor(item, opener) {
  const modal = openAdminModal({
    title: `Edit “${item.title}”`,
    subtitle: "Save updates this article for doctors. Cancel leaves it unchanged.",
    wide: true,
    bodyHtml: libraryFormHtml(item, "lib-edit-form"),
  });
  modal.returnFocus = opener;
  modal.querySelector("#lib-edit-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const errEl = form.querySelector(".lib-form-error");
    try {
      await saveLibraryForm(form);
      closeAdminModal();
      await renderLibrary();
    } catch (err) {
      errEl.textContent = err.message || String(err);
      errEl.hidden = false;
    }
  });
}

async function renderLibrary() {
  const el = document.getElementById("view-library");
  const params = new URLSearchParams({ take: "200" });
  if (libraryUi.q) params.set("q", libraryUi.q);
  if (libraryUi.kind) params.set("kind", libraryUi.kind);
  let items;
  try {
    items = await api(`/library?${params}`);
  } catch (err) {
    el.innerHTML = `${pageHead("Doctor library", "", "")}<p class="error">${escHtml(err.message)}</p>`;
    return;
  }
  if (!Array.isArray(items)) items = [];
  if (libraryUi.published === "yes") items = items.filter((item) => item.published);
  if (libraryUi.published === "draft") items = items.filter((item) => !item.published);
  el.innerHTML = `
    ${pageHead(
      "Doctor library",
      "Find an article, then edit, publish, or unpublish it.",
      "Doctors only see published items under Library. A draft stays hidden until you publish it.",
      `<button type="button" id="lib-refresh" class="secondary">Refresh</button>`
    )}
    <div class="card list-panel">
      <form id="lib-filter" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escHtml(libraryUi.q)}" placeholder="Title, summary, or tag…" />
        </label>
        <label><span>Kind</span>
          <select name="kind">
            <option value="">All kinds</option>
            ${LIBRARY_KINDS.map(
              ([value, label]) =>
                `<option value="${value}" ${libraryUi.kind === value ? "selected" : ""}>${label}</option>`
            ).join("")}
          </select>
        </label>
        <label><span>Show</span>
          <select name="published">
            <option value="all" ${libraryUi.published === "all" ? "selected" : ""}>All</option>
            <option value="yes" ${libraryUi.published === "yes" ? "selected" : ""}>Published</option>
            <option value="draft" ${libraryUi.published === "draft" ? "selected" : ""}>Drafts</option>
          </select>
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="submit">Apply</button>
          <button type="button" class="secondary" id="lib-filter-reset">Reset</button>
        </div>
      </form>
      <div class="table-wrap">
    <table class="data-table">
      <thead>
        <tr>
          <th>Kind</th>
          <th>Title</th>
          <th>Status</th>
          <th>Updated</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${
          items.length
            ? items
                .map(
                  (item) => `<tr data-id="${escHtml(item.id)}">
            <td>${escHtml(libraryKindLabel(item.kind))}</td>
            <td>
              <strong>${escapeHtml(item.title)}</strong>
              <div class="muted small">${escapeHtml(item.summary || "")}</div>
            </td>
            <td>${item.published ? '<span class="badge ok">Published</span>' : '<span class="badge">Draft</span>'}</td>
            <td class="small">${new Date(item.updatedAt).toLocaleString()}</td>
            <td class="row-actions">
              <button type="button" class="secondary" data-edit="1">Edit</button>
              <button type="button" class="secondary" data-toggle-pub="${item.published ? "0" : "1"}">
                ${item.published ? "Unpublish" : "Publish"}
              </button>
              <button type="button" class="ghost" data-delete="1">Delete</button>
            </td>
          </tr>`
                )
                .join("")
            : `<tr><td colspan="5" class="muted">No library articles match this search.</td></tr>`
        }
      </tbody>
    </table>
      </div>
    </div>
    <details class="card module-create" id="lib-form-panel">
      <summary>Publish a new article</summary>
      ${libraryFormHtml(null)}
    </details>`;

  document.getElementById("lib-refresh")?.addEventListener("click", () => void renderLibrary());
  document.getElementById("lib-filter")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    libraryUi.q = String(fd.get("q") || "").trim();
    libraryUi.kind = String(fd.get("kind") || "");
    libraryUi.published = String(fd.get("published") || "all");
    await renderLibrary();
  });
  document.getElementById("lib-filter-reset")?.addEventListener("click", async () => {
    libraryUi.q = "";
    libraryUi.kind = "";
    libraryUi.published = "all";
    await renderLibrary();
  });
  document.getElementById("lib-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const errEl = form.querySelector(".lib-form-error");
    try {
      await saveLibraryForm(form);
      await renderLibrary();
    } catch (err) {
      errEl.textContent = err.message || String(err);
      errEl.hidden = false;
    }
  });

  el.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest("tr")?.dataset.id;
      if (!id) return;
      try {
        const item = await api(`/library/${id}`);
        openLibraryEditor(item, btn);
      } catch (err) {
        alert(err.message || String(err));
      }
    });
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
    ${pageHead(
      "Sync conflicts",
      "These are records that two devices changed differently.",
      "Acknowledge means you have seen it. Close means it is settled. Neither button changes the patient record. A closed case can be reopened."
    )}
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
          <th>Issue</th>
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
            <td><strong>${escHtml(syncStatusLabel(r.status))}</strong></td>
            <td class="small">${escHtml(syncIssueLabel(r.resolution))}</td>
            <td class="small">${escHtml(syncRecordLabel(r.entityType))}${r.entityId ? `<div class="muted nowrap" title="${escapeAttr(r.entityId)}">${escHtml(r.entityId)}</div>` : ""}</td>
            <td class="small">${escHtml(r.reason || "")}</td>
            <td class="small">${escHtml(r.adminNote || "—")}<div class="muted">${escHtml(
                    r.resolvedBy?.fullName || ""
                  )}</div></td>
            <td class="row-actions dense-actions">
              ${(r.status || "open") === "open" ? `<button type="button" class="secondary" data-resolve="acknowledged">Acknowledge</button>` : ""}
              ${(r.status || "open") !== "closed" ? `<button type="button" data-resolve="closed">Close</button>` : ""}
              ${(r.status || "open") !== "open" ? `<button type="button" class="ghost" data-resolve="open">Reopen</button>` : ""}
            </td>
          </tr>`
                )
                .join("")
            : `<tr><td colspan="7" class="muted">${
                syncUi.filter === "open" ? "No open sync issues." : "No cases for this filter."
              }</td></tr>`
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

function syncStatusLabel(status) {
  const key = String(status || "open").trim();
  if (key === "acknowledged") return "Acknowledged";
  if (key === "closed") return "Closed";
  return "Open";
}

function syncIssueLabel(kind) {
  const key = String(kind || "").trim();
  if (key === "server_wins") return "Clinic copy kept";
  if (key === "client_applied") return "Device copy applied";
  if (key === "idempotent_ack") return "Already in sync";
  if (key === "dead_letter") return "Could not apply";
  if (!key) return "—";
  return key.replace(/[_-]+/g, " ");
}

function syncRecordLabel(entityType) {
  const key = String(entityType || "").trim();
  if (key === "Patient") return "Patient";
  if (key === "QueueItem") return "Queue";
  if (key === "Prescription") return "Prescription";
  return key || "—";
}

function auditActionLabel(action) {
  const key = String(action || "").trim();
  if (!key) return "—";
  return key.replace(/\./g, " · ").replace(/_/g, " ");
}

async function renderAudit() {
  const el = document.getElementById("view-audit");
  const params = new URLSearchParams({
    page: String(auditUi.page),
    take: String(auditUi.take),
  });
  if (auditUi.q) params.set("q", auditUi.q);
  let page;
  try {
    page = asPage(await api(`/audit?${params}`), auditUi.take);
  } catch (err) {
    el.innerHTML = `${pageHead("Activity log", "", "")}<p class="error">${escHtml(err.message)}</p>`;
    return;
  }
  auditUi.page = page.page;
  el.innerHTML = `
    ${pageHead(
      "Activity log",
      "Who changed what, newest first.",
      "Search by person, action, or record. This list is a history. It does not undo a change."
    )}
    <div class="card list-panel">
      <form id="audit-filter" class="list-toolbar">
        <label class="grow"><span>Search</span>
          <input name="q" type="search" value="${escHtml(auditUi.q)}" placeholder="Person, action, or record…" />
        </label>
        <div class="panel-actions toolbar-actions">
          <button type="submit">Apply</button>
          <button type="button" class="secondary" id="audit-filter-reset">Reset</button>
        </div>
      </form>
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
                    roleLabel(r.actor?.role) || ""
                  )}</span></td>
            <td class="small" title="${escHtml(r.action)}">${escHtml(auditActionLabel(r.action))}</td>
            <td class="small">${escHtml(r.entityType)} ${escHtml(r.entityId || "")}</td>
          </tr>`
                )
                .join("")
            : `<tr><td colspan="4" class="muted">${auditUi.q ? "No activity matches this search." : "No activity yet."}</td></tr>`
        }
      </tbody>
    </table>
      </div>
      ${pagerHtml({ ...page, idPrefix: "audit-bottom" })}
    </div>`;
  document.getElementById("audit-filter")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    auditUi.q = String(new FormData(e.target).get("q") || "").trim();
    auditUi.page = 1;
    await renderAudit();
  });
  document.getElementById("audit-filter-reset")?.addEventListener("click", async () => {
    auditUi.q = "";
    auditUi.page = 1;
    await renderAudit();
  });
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
