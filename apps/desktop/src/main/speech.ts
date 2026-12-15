/**
 * Desktop dictation entry (language-routed):
 * - Mic·BN (bn*): Chrome/Edge Web Speech only — Whisper fails on Bangla clinic speech.
 * - Mic·EN: local faster-whisper, then Ollama polish (clinical text; Name skips LLM).
 * - Sidecar missing on EN: optional Chrome if CLINICAL_OS_STT_CHROME_FALLBACK=1, else SAPI.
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

function isNameMode(mode?: string): boolean {
  return String(mode || "")
    .trim()
    .toLowerCase() === "name";
}

/** Light EN clinical cleanup via local Qwen — never invent meds; keep doctor wording. */
async function polishEnglishClinical(transcript: string, mode?: string): Promise<{
  text: string;
  polished: boolean;
  engine?: string;
}> {
  const raw = String(transcript || "").trim();
  if (!raw || isNameMode(mode)) {
    return { text: raw, polished: false };
  }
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
    // Reject runaway rewrites / empty hallucination.
    if (out.length > Math.max(40, raw.length * 3)) return { text: raw, polished: false };
    return { text: out, polished: true, engine: res.engine };
  } catch {
    return { text: raw, polished: false };
  }
}

export async function dictateOnceDesktop(opts?: {
  lang?: string;
  seconds?: number;
  mode?: string;
}): Promise<DesktopDictateResult> {
  const seconds = opts?.seconds ?? 12;
  const mode = opts?.mode;
  const lang = opts?.lang;

  // —— Bangla: Chrome / Edge Web Speech only (no Whisper) ——
  if (isBanglaLang(lang)) {
    const chrome = await dictateOnceChrome({ lang: "bn-BD", seconds });
    if (chrome.attempted) {
      return {
        ok: chrome.ok,
        transcript: chrome.transcript,
        error: chrome.error,
        engine: chrome.engine,
      };
    }
    // No Chrome/Edge binary — last resort Windows SAPI with bn culture if present.
    return dictateOnceWindows({ lang: "bn-BD", seconds });
  }

  // —— English: Whisper → Ollama polish ——
  const local = await dictateOnceLocal({
    lang: lang || "en",
    seconds,
    mode,
  });

  if (local.ok && local.transcript.trim()) {
    const polished = await polishEnglishClinical(local.transcript, mode);
    return {
      ok: true,
      transcript: polished.text,
      engine: polished.polished
        ? `${local.engine}+${polished.engine || "ollama"}`
        : local.engine,
    };
  }

  // Whisper sidecar answered (even with no-speech / decode error) — do not open Chrome
  // for English; that masked Whisper failures.
  if (local.attempted) {
    return {
      ok: false,
      transcript: "",
      error: local.error || "No speech heard",
      engine: local.engine,
    };
  }

  // Sidecar missing / disabled only — optional Chrome helper for EN.
  const allowChrome =
    String(process.env.CLINICAL_OS_STT_CHROME_FALLBACK || "").trim() === "1";
  if (allowChrome) {
    const chrome = await dictateOnceChrome({ lang: lang || "en-US", seconds });
    if (chrome.attempted) {
      return {
        ok: chrome.ok,
        transcript: chrome.transcript,
        error: chrome.error,
        engine: chrome.engine,
      };
    }
  }

  return dictateOnceWindows({ lang: lang || "en-US", seconds });
}
