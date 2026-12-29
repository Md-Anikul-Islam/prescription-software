/**
 * Desktop dictation entry:
 * - Only mode=drug (medicine search) uses Whisper + Ollama.
 * - Every other call — omitted mode, clinical, name, intake, chrome, Helper, assistant —
 *   uses the real Chrome/Edge Web Speech helper.
 * - No Chrome/Edge binary → Windows SAPI. Electron's own Chromium Web Speech is unused.
 */
import { ensureLocalLlm, getLocalLlmStatus } from "./llm-local";
import { dictateOnceChrome, stopChromeDictate } from "./speech-chrome";
import {
  dictateOnceLocal,
  ensureLocalStt,
  localDictateStatus,
  stopLocalDictate,
} from "./speech-local";
import { dictateOnceWindows, type DictateOnceResult } from "./speech-win";

export type DesktopDictateResult = DictateOnceResult & {
  engine: string;
};

export { ensureLocalStt, stopLocalDictate, localDictateStatus };

let active: "chrome" | "whisper" | null = null;

function isBanglaLang(lang?: string): boolean {
  return String(lang || "")
    .trim()
    .toLowerCase()
    .startsWith("bn");
}

function normalizeMode(mode?: string): string {
  return String(mode || "")
    .trim()
    .toLowerCase();
}

function chromeLang(lang?: string): string {
  return isBanglaLang(lang) ? "bn-BD" : "en-US";
}

async function dictateChromeBothLangs(
  lang: string | undefined,
  seconds: number
): Promise<DesktopDictateResult> {
  const speechLang = chromeLang(lang);
  const chrome = await dictateOnceChrome({ lang: speechLang, seconds });
  if (chrome.attempted) {
    return {
      ok: chrome.ok,
      transcript: chrome.transcript,
      error: chrome.error,
      engine: chrome.engine,
    };
  }
  return dictateOnceWindows({ lang: speechLang, seconds });
}

/** Ends the running dictation and keeps what was heard so far. */
export async function stopDesktopDictate(): Promise<void> {
  if (active === "chrome") stopChromeDictate();
  else if (active === "whisper") await stopLocalDictate();
}

export async function dictateOnceDesktop(opts?: {
  lang?: string;
  seconds?: number;
  mode?: string;
}): Promise<DesktopDictateResult> {
  const seconds = opts?.seconds ?? 12;
  const mode = opts?.mode;
  const lang = opts?.lang;
  const medicine = normalizeMode(mode) === "drug";

  if (active) {
    return {
      ok: false,
      transcript: "",
      error: "Dictation already in progress — stop the other Mic first",
      engine: medicine ? "faster-whisper" : "chrome-web-speech",
    };
  }
  active = medicine ? "whisper" : "chrome";
  try {
    // —— Everything except medicine search: Chrome/Edge ——
    if (!medicine) {
      // Helper stops on the first final transcript.
      return await dictateChromeBothLangs(lang, Math.min(Math.max(seconds, 7), 10));
    }

    // —— Medicine search only: Whisper → Ollama (both inside the sidecar) ——
    if (!getLocalLlmStatus().ready) void ensureLocalLlm().catch(() => false);
    const local = await dictateOnceLocal({ lang: "en", seconds, mode: "drug" });
    if (local.ok && local.transcript.trim()) {
      return { ok: true, transcript: local.transcript, engine: local.engine };
    }
    if (!local.attempted) {
      return {
        ok: false,
        transcript: "",
        error: `${local.error || "Local Whisper is not running"} — medicine voice needs Whisper`,
        engine: local.engine,
      };
    }
    return {
      ok: false,
      transcript: "",
      error: local.error || "No speech heard",
      engine: local.engine,
    };
  } finally {
    active = null;
  }
}
