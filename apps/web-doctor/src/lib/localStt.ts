/**
 * Browser client for the local faster-whisper sidecar (same PC only).
 * Default http://127.0.0.1:8765 — override via window.CLINICAL_OS_STT_URL or localStorage.
 */

export type LocalSttDictateResult = {
  ok: boolean;
  transcript: string;
  engine: string;
  error?: string;
  fallback?: boolean;
};

export type LocalSttStatus = {
  ok: boolean;
  ready?: boolean;
  recording?: boolean;
  phase?: string;
  speech?: boolean;
  level?: number;
};

const LS_KEY = "cos.stt.url";
const DEFAULT_URL = "http://127.0.0.1:8765";
/** The sidecar moves here when another program holds 8765. */
const ALT_URL = "http://127.0.0.1:18765";

let cachedReady: boolean | null = null;
let cachedAt = 0;
const ACTIVE_KEY = "cos.stt.active";
let activeUrl = DEFAULT_URL;
try {
  if (localStorage.getItem(ACTIVE_KEY) === ALT_URL) activeUrl = ALT_URL;
} catch {
  /* private mode */
}

function configuredUrl(): string {
  const w = window as unknown as { CLINICAL_OS_STT_URL?: string };
  const fromWindow = String(w.CLINICAL_OS_STT_URL || "").trim();
  if (fromWindow) return fromWindow.replace(/\/$/, "");
  try {
    const fromLs = String(localStorage.getItem(LS_KEY) || "").trim();
    if (fromLs) return fromLs.replace(/\/$/, "");
  } catch {
    /* private mode */
  }
  return "";
}

export function localSttBaseUrl(): string {
  return configuredUrl() || activeUrl;
}

function mapLang(lang?: string): "en" | "bn" | "auto" {
  const s = String(lang || "").toLowerCase();
  if (s.startsWith("bn")) return "bn";
  if (s.startsWith("en")) return "en";
  return "auto";
}

async function getJson<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = 4_000,
  base = localSttBaseUrl()
): Promise<{ ok: boolean; data?: T; error?: string; status?: number }> {
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${path}`, {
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
    const data = (await res.json()) as T;
    return { ok: true, data, status: res.status };
  } catch (ex) {
    return {
      ok: false,
      error: ex instanceof Error ? ex.message : "Local STT unreachable",
    };
  } finally {
    window.clearTimeout(t);
  }
}

/** Fast probe — caches briefly so Mic UI does not hammer /health. */
export async function probeLocalStt(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && cachedReady != null && now - cachedAt < 8_000) return cachedReady;
  const fixed = configuredUrl();
  const urls = fixed ? [fixed] : [activeUrl, activeUrl === DEFAULT_URL ? ALT_URL : DEFAULT_URL];
  cachedReady = false;
  for (const url of urls) {
    const res = await getJson<{ ok?: boolean; engine?: string }>("/health", undefined, 2_000, url);
    // Sidecar up even if model still loading (ready:false) — Mic can wait on dictate.
    if (res.ok && res.data?.ok !== false && res.data?.engine === "faster-whisper") {
      activeUrl = url;
      if (!fixed) {
        try {
          localStorage.setItem(ACTIVE_KEY, url);
        } catch {
          /* private mode */
        }
      }
      cachedReady = true;
      break;
    }
  }
  cachedAt = now;
  return cachedReady;
}

export function invalidateLocalSttProbe(): void {
  cachedReady = null;
  cachedAt = 0;
}

export async function localDictateStatus(): Promise<LocalSttStatus> {
  const res = await getJson<LocalSttStatus>("/dictate/status", undefined, 1_500);
  if (!res.ok || !res.data) return { ok: false };
  return { ...res.data, ok: true };
}

export async function localDictateStop(): Promise<{ ok: boolean }> {
  const res = await getJson<{ ok?: boolean }>(
    "/dictate/stop",
    { method: "POST", body: "{}" },
    2_000
  );
  return { ok: !!(res.ok && res.data?.ok !== false) };
}

export async function dictateOnceLocal(opts?: {
  lang?: string;
  seconds?: number;
  mode?: string;
}): Promise<LocalSttDictateResult> {
  const seconds = Math.max(3, Math.min(45, Math.floor(opts?.seconds ?? 12)));
  const lang = mapLang(opts?.lang);
  const modeRaw = String(opts?.mode || "auto").toLowerCase();
  // drug: the sidecar runs Whisper, then Ollama maps the words to a formulary name.
  const mode = ["name", "clinical", "auto", "drug"].includes(modeRaw) ? modeRaw : "auto";
  const timeoutMs = (seconds + 120) * 1000;
  const res = await getJson<{
    ok?: boolean;
    transcript?: string;
    error?: string;
    fallback?: boolean;
    engine?: string;
  }>(
    "/dictate",
    {
      method: "POST",
      body: JSON.stringify({ lang, seconds, mode }),
    },
    timeoutMs
  );

  if (!res.ok || !res.data) {
    // 409 = another Mic in progress — sidecar is up; do not poison the health cache.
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
