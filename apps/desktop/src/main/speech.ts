/**
 * Desktop dictation entry:
 * 1) Local faster-whisper sidecar (continuous buffer — best accuracy / fewer skips)
 * 2) Chrome/Edge Web Speech helper
 * 3) Windows SAPI offline fallback
 */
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

export async function dictateOnceDesktop(opts?: {
  lang?: string;
  seconds?: number;
  mode?: string;
}): Promise<DesktopDictateResult> {
  const local = await dictateOnceLocal({
    lang: opts?.lang,
    seconds: opts?.seconds ?? 12,
    mode: opts?.mode,
  });

  if (local.ok && local.transcript.trim()) {
    return {
      ok: true,
      transcript: local.transcript,
      engine: local.engine,
    };
  }

  // Whisper sidecar answered (even with no-speech / decode error) — never open the
  // slow Chrome helper; that masked Whisper failures for the whole clinic Mic path.
  if (local.attempted) {
    return {
      ok: false,
      transcript: "",
      error: local.error || "No speech heard",
      engine: local.engine,
    };
  }

  // Sidecar missing / disabled only — optional Chrome helper (off unless explicitly enabled).
  const allowChrome =
    String(process.env.CLINICAL_OS_STT_CHROME_FALLBACK || "").trim() === "1";
  if (allowChrome) {
    const chrome = await dictateOnceChrome(opts);
    if (chrome.attempted) {
      return {
        ok: chrome.ok,
        transcript: chrome.transcript,
        error: chrome.error,
        engine: chrome.engine,
      };
    }
  }

  return dictateOnceWindows(opts);
}
