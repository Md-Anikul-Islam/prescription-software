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
}): Promise<DesktopDictateResult> {
  const local = await dictateOnceLocal({
    lang: opts?.lang,
    seconds: opts?.seconds ?? 12,
  });

  if (local.ok && local.transcript.trim()) {
    return {
      ok: true,
      transcript: local.transcript,
      engine: local.engine,
    };
  }

  // Local engine available but soft-failed in a way that should fall through
  // (model missing / mic open failed). Do not fall through on plain "no speech".
  if (local.attempted && !local.fallback) {
    return {
      ok: false,
      transcript: "",
      error: local.error,
      engine: local.engine,
    };
  }

  // Chrome --app helper is slow to appear — only when Whisper sidecar is missing
  // or mic/model hard-failed (fallback:true). Transcription errors stay on Whisper.
  if (!local.attempted || local.fallback) {
    const chrome = await dictateOnceChrome(opts);
    if (chrome.attempted) {
      return {
        ok: chrome.ok,
        transcript: chrome.transcript,
        error: chrome.error,
        engine: chrome.engine,
      };
    }
    return dictateOnceWindows(opts);
  }

  return {
    ok: false,
    transcript: "",
    error: local.error || "Dictation failed",
    engine: local.engine,
  };
}
