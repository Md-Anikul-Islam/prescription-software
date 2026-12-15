/**
 * Browser client for local faster-whisper sidecar (same PC).
 * Default http://127.0.0.1:8765 — override via window.CLINICAL_OS_STT_URL or localStorage cos.stt.url
 */

const LS_KEY = "cos.stt.url";
const DEFAULT_URL = "http://127.0.0.1:8765";

let cachedReady = null;
let cachedAt = 0;

export function localSttBaseUrl() {
  const fromWindow = String(window.CLINICAL_OS_STT_URL || "").trim();
  if (fromWindow) return fromWindow.replace(/\/$/, "");
  try {
    const fromLs = String(localStorage.getItem(LS_KEY) || "").trim();
    if (fromLs) return fromLs.replace(/\/$/, "");
  } catch {
    /* ignore */
  }
  return DEFAULT_URL;
}

function mapLang(lang) {
  const s = String(lang || "").toLowerCase();
  if (s.startsWith("bn")) return "bn";
  if (s.startsWith("en")) return "en";
  return "auto";
}

async function getJson(path, init, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${localSttBaseUrl()}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers || {}),
      },
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { ok: false, error: detail || `HTTP ${res.status}`, status: res.status };
    }
    return { ok: true, data: await res.json(), status: res.status };
  } catch (ex) {
    return {
      ok: false,
      error: ex instanceof Error ? ex.message : "Local STT unreachable",
    };
  } finally {
    window.clearTimeout(t);
  }
}

export async function probeLocalStt(force = false) {
  const now = Date.now();
  if (!force && cachedReady != null && now - cachedAt < 8000) return cachedReady;
  const res = await getJson("/health", undefined, 2000);
  cachedReady = !!(res.ok && res.data && res.data.ok !== false);
  cachedAt = now;
  return cachedReady;
}

export function invalidateLocalSttProbe() {
  cachedReady = null;
  cachedAt = 0;
}

export async function localDictateStatus() {
  const res = await getJson("/dictate/status", undefined, 1500);
  if (!res.ok || !res.data) return { ok: false };
  return { ok: true, ...res.data };
}

export async function localDictateStop() {
  const res = await getJson("/dictate/stop", { method: "POST", body: "{}" }, 2000);
  return { ok: !!(res.ok && res.data?.ok !== false) };
}

export async function dictateOnceLocal(opts = {}) {
  const seconds = Math.max(3, Math.min(45, Math.floor(opts.seconds ?? 12)));
  const lang = mapLang(opts.lang);
  const mode = String(opts.mode || "auto").toLowerCase();
  const timeoutMs = (seconds + 120) * 1000;
  const res = await getJson(
    "/dictate",
    {
      method: "POST",
      body: JSON.stringify({
        lang,
        seconds,
        mode: ["name", "clinical", "auto"].includes(mode) ? mode : "auto",
      }),
    },
    timeoutMs
  );

  if (!res.ok || !res.data) {
    const busy = res.status === 409 || /already in progress/i.test(String(res.error || ""));
    if (!busy) invalidateLocalSttProbe();
    return {
      ok: false,
      transcript: "",
      engine: "faster-whisper",
      error: busy
        ? "Dictation already in progress — stop the other Mic first"
        : res.error || "Local STT request failed",
      fallback: !busy,
    };
  }

  const transcript = String(res.data.transcript || "").trim();
  if (res.data.ok && transcript) {
    return {
      ok: true,
      transcript,
      engine: String(res.data.engine || "faster-whisper"),
      fallback: false,
    };
  }

  return {
    ok: false,
    transcript: "",
    engine: String(res.data.engine || "faster-whisper"),
    error: res.data.error || "No speech heard",
    fallback: !!res.data.fallback,
  };
}
