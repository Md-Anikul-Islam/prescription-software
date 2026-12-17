/**
 * Desktop dictation entry (language-routed):
 * - mode=chrome | intake: Chrome/Edge for EN and BN (assistant desk + doctor chrome fields).
 * - Mic·BN (bn*): Chrome/Edge Web Speech only.
 * - Mic·EN clinical/drug: Whisper + Ollama (doctor clinical / medicine search).
 * - Mic·EN name (doctor): Whisper + Ollama demographics — assistant always sends mode=chrome instead.
 * - Sidecar missing on EN clinical/name: optional Chrome if CLINICAL_OS_STT_CHROME_FALLBACK=1, else SAPI.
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

/** Chrome/Edge for both EN and BN (intake demographics + clinical chart text). */
function isChromeFieldMode(mode?: string): boolean {
  const m = normalizeMode(mode);
  return m === "intake" || m === "chrome";
}

function whisperModeFor(mode?: string): string {
  const m = normalizeMode(mode);
  if (m === "name") return "name";
  // drug search uses clinical Whisper + formulary repair (no name-mode skip).
  if (m === "clinical" || m === "drug") return "clinical";
  return "auto";
}

function chromeLang(lang?: string): string {
  return isBanglaLang(lang) ? "bn-BD" : "en-US";
}

async function polishEnglishClinical(
  transcript: string,
  opts?: { drugSearch?: boolean }
): Promise<{
  text: string;
  polished: boolean;
  engine?: string;
}> {
  const drugSearch = !!opts?.drugSearch;
  const raw = String(transcript || "").trim();
  if (!raw) return { text: raw, polished: false };
  try {
    const res = await localLlmAsk({
      system: drugSearch
        ? "You fix Bangladesh clinic spoken medicine search text (BD accents OK). " +
          "Map misheard brands to common DGDA spellings (e.g. cyclo/sicklo→Seclo, faxo→Fexo, " +
          "nappa→Napa, amodis, maxpro, losec, pantoprazole brands). " +
          "Output ONLY the corrected brand/generic search phrase — no quotes, no extra words."
        : "You clean English clinical dictation for a Bangladesh clinic prescription. " +
          "Fix obvious spelling of common drug brands and medical terms. " +
          "Keep the doctor's meaning and length. Do not add diagnoses, doses, or advice. " +
          "Output ONLY the cleaned transcript — no quotes, no preamble.",
      user: raw.slice(0, drugSearch ? 200 : 2000),
      temperature: 0.05,
      numPredict: drugSearch ? 48 : 160,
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

async function polishEnglishName(transcript: string): Promise<{
  text: string;
  polished: boolean;
  engine?: string;
}> {
  const raw = String(transcript || "").trim();
  if (!raw) return { text: raw, polished: false };
  try {
    const res = await localLlmAsk({
      system:
        "You clean an English patient name (Bangladesh). Fix spelling only. " +
        "Do NOT invent medicines. Output ONLY the cleaned name — no quotes.",
      user: raw.slice(0, 200),
      temperature: 0.1,
      numPredict: 40,
    });
    if (!res.ok) return { text: raw, polished: false };
    let out = String(res.text || "")
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "")
      .trim();
    if (!out || out.length > Math.max(40, raw.length * 3)) return { text: raw, polished: false };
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

  // —— Intake + clinical chart (complaint/history/O/E/dx/advice): Chrome/Edge EN+BN ——
  if (isChromeFieldMode(mode)) {
    // Short window — helper stops on first final transcript; long max felt like lag.
    return dictateChromeBothLangs(lang, Math.min(seconds, 7));
  }

  // —— Bangla (clinical / name): Chrome / Edge only ——
  if (isBanglaLang(lang)) {
    return dictateChromeBothLangs(lang, seconds);
  }

  // —— English clinical / name: Whisper → Ollama ——
  const local = await dictateOnceLocal({
    lang: lang || "en",
    seconds,
    mode: whisperModeFor(mode),
  });

  if (local.ok && local.transcript.trim()) {
    const m = normalizeMode(mode);
    const polished =
      m === "name"
        ? await polishEnglishName(local.transcript)
        : await polishEnglishClinical(local.transcript, { drugSearch: m === "drug" });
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
