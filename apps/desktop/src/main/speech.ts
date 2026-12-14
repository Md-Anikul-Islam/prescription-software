/**
 * Desktop dictation entry:
 * 1) Local faster-whisper sidecar (continuous buffer — best accuracy / fewer skips)
 * 2) Chrome/Edge Web Speech helper
 * 3) Windows SAPI offline fallback
 */
import { dictateOnceChrome } from "./speech-chrome";
import { dictateOnceLocal, ensureLocalStt } from "./speech-local";
import { dictateOnceWindows, type DictateOnceResult } from "./speech-win";

export type DesktopDictateResult = DictateOnceResult & {
  engine: string;
};

export { ensureLocalStt };

export async function dictateOnceDesktop(opts?: {
  lang?: string;
  seconds?: number;
}): Promise<DesktopDictateResult> {
  const local = await dictateOnceLocal({
    lang: opts?.lang,
    // Slightly longer default so a full clinical phrase fits one buffer.
    seconds: opts?.seconds ?? 14,
  });
  if (local.attempted) {
    // Local engine was available — trust it (success or clear no-speech / error).
    // Do not fall through on failure: dual engines fighting the mic causes skips.
    return {
      ok: local.ok,
      transcript: local.transcript,
      error: local.error,
      engine: local.engine,
    };
  }

  const chrome = await dictateOnceChrome(opts);
  if (chrome.attempted) {
    return {
      ok: chrome.ok,
      transcript: chrome.transcript,
      error: chrome.error,
      engine: chrome.engine,
    };
  }

  // No Chrome/Edge binary — offline Windows SAPI (lower accuracy).
  return dictateOnceWindows(opts);
}
