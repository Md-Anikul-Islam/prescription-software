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

let cachedReady: boolean | null = null;
let cachedAt = 0;

export function localSttBaseUrl(): string {
  const w = window as unknown as { CLINICAL_OS_STT_URL?: string };
  const fromWindow = String(w.CLINICAL_OS_STT_URL || "").trim();
  if (fromWindow) return fromWindow.replace(/\/$/, "");
  try {
    const fromLs = String(localStorage.getItem(LS_KEY) || "").trim();
    if (fromLs) return fromLs.replace(/\/$/, "");
  } catch {
    /* private mode */
  }
  return DEFAULT_URL;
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
  timeoutMs = 4_000
): Promise<{ ok: boolean; data?: T; error?: string; status?: number }> {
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
  const res = await getJson<{ ok?: boolean; ready?: boolean }>("/health", undefined, 2_000);
  // Sidecar up even if model still loading (ready:false) — Mic can wait on dictate.
  cachedReady = !!(res.ok && res.data && res.data.ok !== false);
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

/**
 * Medicine-search only. Polish a Whisper transcript with the local Ollama/Qwen
 * server on this PC. Returns the original text when Ollama is down or unreachable.
 */
export async function polishMedicineSearchLocal(transcript: string): Promise<{
  text: string;
  polished: boolean;
}> {
  const raw = String(transcript || "").trim();
  if (!raw) return { text: raw, polished: false };
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 20_000);
  try {
    let model = "qwen3:4b-instruct";
    try {
      const tags = await fetch("http://127.0.0.1:11434/api/tags", {
        signal: ctrl.signal,
        headers: { Accept: "application/json" },
      });
      if (tags.ok) {
        const data = (await tags.json()) as { models?: Array<{ name?: string }> };
        const named = data.models?.map((m) => String(m.name || "")).filter(Boolean) ?? [];
        model =
          named.find((n) => n.includes("qwen3")) ||
          named.find((n) => n.includes("qwen")) ||
          named[0] ||
          model;
      }
    } catch {
      /* tags optional — still try the default model */
    }
    const res = await fetch("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          {
            role: "system",
            content:
              "You fix Bangladesh clinic spoken medicine search text (BD accents OK). " +
              "Map misheard brands to common DGDA spellings (e.g. cyclo/sicklo→Seclo, faxo→Fexo, " +
              "nappa→Napa, amodis, maxpro, losec, pantoprazole brands). " +
              "Output ONLY the corrected brand/generic search phrase — no quotes, no extra words.",
          },
          { role: "user", content: raw.slice(0, 200) },
        ],
        options: { temperature: 0.05, num_predict: 48 },
      }),
    });
    if (!res.ok) return { text: raw, polished: false };
    const data = (await res.json()) as { message?: { content?: string } };
    let out = String(data.message?.content || "")
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "")
      .replace(/^(cleaned|transcript|output|brand)\s*:\s*/i, "")
      .trim();
    if (!out) return { text: raw, polished: false };
    if (out.length > Math.max(40, raw.length * 3)) return { text: raw, polished: false };
    return { text: out, polished: true };
  } catch {
    return { text: raw, polished: false };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function dictateOnceLocal(opts?: {
  lang?: string;
  seconds?: number;
  mode?: string;
}): Promise<LocalSttDictateResult> {
  const seconds = Math.max(3, Math.min(45, Math.floor(opts?.seconds ?? 12)));
  const lang = mapLang(opts?.lang);
  const modeRaw = String(opts?.mode || "auto").toLowerCase();
  const mode = ["name", "clinical", "auto"].includes(modeRaw) ? modeRaw : "auto";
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
