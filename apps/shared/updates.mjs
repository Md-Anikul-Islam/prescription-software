/**
 * Detects new web deployments and changed shared data in every panel.
 * Never reloads a page by itself: the user may be writing a prescription.
 */

const CHECK_MS = 30_000;

function isDesktop() {
  return (
    location.protocol === "file:" ||
    !!window.clinicalOSDesktop ||
    /Electron/i.test(navigator.userAgent || "")
  );
}

function apiBase(panel) {
  if (window.CLINICAL_OS_API_URL) return String(window.CLINICAL_OS_API_URL).replace(/\/$/, "");
  if (import.meta.env.DEV && (panel === "doctor" || panel === "assistant")) return "/api";
  if (import.meta.env.VITE_API_URL) return String(import.meta.env.VITE_API_URL).replace(/\/$/, "");
  if (panel === "doctor") {
    const meta = document.querySelector('meta[name="clinical-os-api"]');
    if (meta?.getAttribute("content")) return String(meta.getAttribute("content")).replace(/\/$/, "");
  }
  if (panel === "store" && /:(5180)\b/.test(location.origin)) return `${location.origin}/api`;
  return "http://127.0.0.1:3001";
}

function entryScripts(doc) {
  return [...doc.querySelectorAll('script[type="module"][src]')]
    .map((s) => new URL(s.getAttribute("src"), location.href).pathname)
    .sort()
    .join("|");
}

function showUpdate() {
  if (document.getElementById("cos-update-notice") || !document.body) return;
  const box = document.createElement("div");
  box.id = "cos-update-notice";
  box.setAttribute("role", "status");
  box.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;align-items:center;gap:12px;max-width:calc(100vw - 32px);padding:12px 14px;border-radius:10px;background:#123c32;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.22);font:14px/1.4 system-ui,sans-serif";
  const text = document.createElement("span");
  text.textContent = "A new version is available. Save your work, then reload.";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Reload";
  button.style.cssText =
    "border:0;border-radius:6px;padding:7px 12px;background:#fff;color:#123c32;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap";
  button.addEventListener("click", () => {
    const url = new URL(location.href);
    url.searchParams.set("_v", String(Date.now()));
    location.replace(url.toString());
  });
  box.append(text, button);
  document.body.appendChild(box);
}

export function startUpdates(panel) {
  if (window.__cosUpdatesStarted) return;
  window.__cosUpdatesStarted = true;

  const initialScripts = entryScripts(document);
  let previous = null;
  let running = false;
  let lastCheck = 0;

  async function checkDeployment() {
    if (!import.meta.env.PROD || isDesktop() || !initialScripts) return;
    try {
      const res = await fetch(location.pathname + location.search, {
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "text/html" },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) return;
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const latest = entryScripts(doc);
      if (latest && latest !== initialScripts) showUpdate();
    } catch {
      /* offline: check again later */
    }
  }

  async function checkContent() {
    try {
      const base = apiBase(panel);
      const res = await fetch(`${base}/content-version`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return;
      const next = await res.json();
      if (!next || typeof next !== "object") return;
      if (previous && previous.base === base) {
        const changed = Object.keys(next).filter((key) => previous.value[key] !== next[key]);
        if (changed.length) {
          window.dispatchEvent(new CustomEvent("cos:content-changed", { detail: { changed } }));
        }
      }
      previous = { base, value: next };
    } catch {
      /* keep the last known version */
    }
  }

  async function check(force = false) {
    if (running) return;
    const now = Date.now();
    if (!force && now - lastCheck < 3000) return;
    running = true;
    lastCheck = now;
    try {
      await Promise.all([checkDeployment(), checkContent()]);
    } finally {
      running = false;
    }
  }

  window.addEventListener("vite:preloadError", () => {
    if (!isDesktop()) showUpdate();
  });

  const begin = () => {
    void check(true);
    window.setInterval(() => {
      if (document.visibilityState !== "hidden") void check();
    }, CHECK_MS);
    window.addEventListener("focus", () => void check());
    window.addEventListener("online", () => void check(true));
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) void check(true);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void check();
    });
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", begin, { once: true });
  else begin();
}
