/**
 * Desktop dictation entry:
 * - Only mode=drug + English (medicine search) uses Whisper + Ollama.
 * - Every other call — omitted mode, clinical, name, intake, chrome, Helper, assistant,
 *   and Bangla including medicine — uses the real Chrome/Edge Web Speech helper.
 * - No Chrome/Edge binary → Windows SAPI. Electron's own Chromium Web Speech is unused.
 */
import { localLlmAsk } from "./llm-local";
import { dictateOnceChrome } from "./speech-chrome";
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

/** Whisper + Ollama is medicine-search only, and only for English. */
function isMedicineWhisper(mode?: string, lang?: string): boolean {
  return normalizeMode(mode) === "drug" && !isBanglaLang(lang);
}

function chromeLang(lang?: string): string {
  return isBanglaLang(lang) ? "bn-BD" : "en-US";
}

async function polishMedicineSearch(transcript: string): Promise<{
  text: string;
  polished: boolean;
  engine?: string;
}> {
  const raw = String(transcript || "").trim();
  if (!raw) return { text: raw, polished: false };
  try {
    const res = await localLlmAsk({
      system:
        "You fix Bangladesh clinic spoken medicine search text (BD accents OK). " +
        "Map misheard brands to common DGDA spellings (e.g. cyclo/sicklo→Seclo, faxo→Fexo, " +
        "nappa→Napa, amodis, maxpro, losec, pantoprazole brands). " +
        "Output ONLY the corrected brand/generic search phrase — no quotes, no extra words.",
      user: raw.slice(0, 200),
      temperature: 0.05,
      numPredict: 48,
    });
    if (!res.ok) return { text: raw, polished: false };
    let out = String(res.text || "")
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "")
      .replace(/^(cleaned|transcript|output|brand)\s*:\s*/i, "")
      .trim();
    if (!out) return { text: raw, polished: false };
    if (out.length > Math.max(40, raw.length * 3)) return { text: raw, polished: false };
    return { text: out, polished: true, engine: res.engine };
  } catch {
    return { text: raw, polished: false };
  }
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

export async function dictateOnceDesktop(opts?: {
  lang?: string;
  seconds?: number;
  mode?: string;
}): Promise<DesktopDictateResult> {
  const seconds = opts?.seconds ?? 12;
  const mode = opts?.mode;
  const lang = opts?.lang;

  // —— Everything except English medicine search: Chrome/Edge ——
  if (!isMedicineWhisper(mode, lang)) {
    // Short window — helper stops on first final transcript; long max felt like lag.
    return dictateChromeBothLangs(lang, Math.min(seconds, 7));
  }

  // —— English medicine search only: Whisper → Ollama ——
  const local = await dictateOnceLocal({
    lang: lang || "en",
    seconds,
    mode: "clinical",
  });

  if (local.ok && local.transcript.trim()) {
    const polished = await polishMedicineSearch(local.transcript);
    return {
      ok: true,
      transcript: polished.text,
      engine: polished.polished
        ? `${local.engine}+${polished.engine || "ollama"}`
        : local.engine,
    };
  }

  const localErr = String(local.error || "");
  const micFail =
    /microphone|device\s*-?\d+|querying device|record failed|audio.?capture|no mic/i.test(
      localErr
    );
  // Mic/device failure (or explicit fallback flag): try Chrome/Edge then Windows SAPI.
  if (local.attempted && (micFail || local.fallback)) {
    const chrome = await dictateChromeBothLangs(lang || "en-US", seconds);
    if (chrome.ok && chrome.transcript.trim()) return chrome;
    const win = await dictateOnceWindows({ lang: lang || "en-US", seconds });
    if (win.ok && win.transcript.trim()) return win;
    return {
      ok: false,
      transcript: "",
      error:
        localErr ||
        chrome.error ||
        win.error ||
        "Microphone unavailable — check Windows Privacy → Microphone",
      engine: chrome.engine || win.engine || local.engine,
    };
  }

  if (local.attempted) {
    return {
      ok: false,
      transcript: "",
      error: local.error || "No speech heard",
      engine: local.engine,
    };
  }

  const allowChrome =
    String(process.env.CLINICAL_OS_STT_CHROME_FALLBACK || "").trim() === "1";
  if (allowChrome) {
    return dictateChromeBothLangs(lang || "en-US", seconds);
  }

  return dictateOnceWindows({ lang: lang || "en-US", seconds });
}
