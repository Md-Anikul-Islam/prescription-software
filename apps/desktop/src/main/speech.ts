/**
 * Desktop dictation entry (language-routed):
 * - Mic·BN (bn*): Chrome/Edge Web Speech only.
 * - Mic·EN clinical: Whisper + Ollama (may fix drug/medical spellings).
 * - Mic·EN name: Whisper + Ollama demographics (assistant Name, etc.).
 * - mode=intake (doctor solo Name/Phone/Age): Chrome/Edge for EN and BN — no Whisper.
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

function isIntakeMode(mode?: string): boolean {
  return normalizeMode(mode) === "intake";
}

function whisperModeFor(mode?: string): string {
  const m = normalizeMode(mode);
  if (m === "name") return "name";
  if (m === "clinical") return "clinical";
  return "auto";
}

function chromeLang(lang?: string): string {
  return isBanglaLang(lang) ? "bn-BD" : "en-US";
}

async function polishEnglishClinical(transcript: string): Promise<{
  text: string;
  polished: boolean;
  engine?: string;
}> {
  const raw = String(transcript || "").trim();
  if (!raw) return { text: raw, polished: false };
  try {
    const res = await localLlmAsk({
      system:
        "You clean English clinical dictation for a Bangladesh clinic prescription. " +
        "Fix obvious spelling of common drug brands and medical terms. " +
        "Keep the doctor's meaning and length. Do not add diagnoses, doses, or advice. " +
        "Output ONLY the cleaned transcript — no quotes, no preamble.",
      user: raw.slice(0, 2000),
      temperature: 0.1,
      numPredict: 160,
    });
    if (!res.ok) return { text: raw, polished: false };
    let out = String(res.text || "")
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "")
      .replace(/^(cleaned|transcript|output)\s*:\s*/i, "")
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

  // —— Doctor solo intake (Name/Phone/Age): Chrome/Edge for EN and BN ——
  if (isIntakeMode(mode)) {
    return dictateChromeBothLangs(lang, seconds);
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
    const polished =
      normalizeMode(mode) === "name"
        ? await polishEnglishName(local.transcript)
        : await polishEnglishClinical(local.transcript);
    return {
      ok: true,
      transcript: polished.text,
      engine: polished.polished
        ? `${local.engine}+${polished.engine || "ollama"}`
        : local.engine,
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
