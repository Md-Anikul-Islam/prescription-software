import { useEffect, useRef, useState, type MouseEvent } from "react";
import { getOrgPublicCached } from "../lib/orgControls";
import {
  formatDictationValue,
  getSpeechRecognition,
  mergeDictationChunk,
  MIN_SPEECH_CONFIDENCE,
  pickBestAlternative,
  repairClinicalTranscript,
  type DictationMode,
  type SpeechRec,
} from "../lib/voiceDictation";
import { useToast } from "../lib/toast";

type Props = {
  mode?: DictationMode;
  /** Current controlled value (for append on text fields). */
  value?: string;
  onTranscript: (next: string) => void;
  label?: string;
};

const FATAL_SPEECH_ERRORS = new Set([
  "not-allowed",
  "service-not-allowed",
  "audio-capture",
  "network",
]);

async function ensureMicPermission(): Promise<boolean> {
  if (!navigator.mediaDevices?.getUserMedia) return true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return true;
  } catch {
    return false;
  }
}

function isElectronShell(): boolean {
  return !!window.clinicalOSDesktop || /Electron/i.test(navigator.userAgent);
}

function hasDesktopDictate(): boolean {
  return typeof window.clinicalOSDesktop?.dictateOnce === "function";
}

/** Mic accepts English or Bangla — no EN/BN toggle. */
export function DictationMic({
  mode = "text",
  value = "",
  onTranscript,
  label,
}: Props) {
  const { toast } = useToast();
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  const stopRequested = useRef(false);
  const fatalError = useRef(false);
  const valueRef = useRef(value);
  const modeRef = useRef(mode);
  const langTurn = useRef(0);
  const supported = hasDesktopDictate() || !!getSpeechRecognition();
  const allowed = getOrgPublicCached().features.dictation;

  useEffect(() => {
    valueRef.current = value;
  }, [value]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  function hardStop() {
    stopRequested.current = true;
    try {
      recRef.current?.abort?.();
      recRef.current?.stop();
    } catch {
      /* ignore */
    }
    recRef.current = null;
    setListening(false);
  }

  useEffect(() => {
    const onGlobalStop = () => hardStop();
    window.addEventListener("cos:stop-dictation", onGlobalStop);
    return () => {
      window.removeEventListener("cos:stop-dictation", onGlobalStop);
      hardStop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!allowed) return null;

  function applyFinalUtterance(raw: string, confidence: number) {
    if (confidence < MIN_SPEECH_CONFIDENCE) {
      toast("Unclear speech — please repeat a bit slower", "err");
      return;
    }
    const repaired = repairClinicalTranscript(raw);
    if (modeRef.current === "text") {
      const merged = mergeDictationChunk(valueRef.current, repaired);
      onTranscript(merged);
      valueRef.current = merged;
      return;
    }
    const next = formatDictationValue(repaired, modeRef.current, valueRef.current);
    if (next == null) {
      toast("Could not understand that — try again", "err");
      return;
    }
    onTranscript(next);
    valueRef.current = next;
  }

  async function startDesktopNativeDictation() {
    const dictate = window.clinicalOSDesktop?.dictateOnce;
    if (!dictate) return false;
    stopRequested.current = false;
    fatalError.current = false;
    setListening(true);
    toast("Listening — speak English or বাংলা", "ok");
    try {
      const result = await dictate({ lang: "auto", seconds: 10 });
      if (stopRequested.current) return true;
      if (!result?.ok || !result.transcript?.trim()) {
        toast(result?.error || "No speech heard — click Mic and speak again", "err");
        return true;
      }
      const viaSapi = String(result.engine || "").includes("sapi");
      applyFinalUtterance(result.transcript, viaSapi ? 0.85 : 0.92);
      toast(
        viaSapi
          ? "Dictation captured (Windows offline — install Chrome for better accuracy)"
          : "Dictation captured",
        "ok"
      );
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Desktop dictation failed", "err");
    } finally {
      setListening(false);
      recRef.current = null;
    }
    return true;
  }

  async function startRecognition() {
    if (isElectronShell()) {
      if (!hasDesktopDictate()) {
        toast(
          "Windows dictation bridge missing — fully quit Clinical OS (all windows), then start apps/desktop again",
          "err"
        );
        return;
      }
      await startDesktopNativeDictation();
      return;
    }

    const SR = getSpeechRecognition();
    if (!SR) {
      toast("Voice dictation needs Chrome, Edge, or the Clinical OS desktop app", "err");
      return;
    }

    const micOk = await ensureMicPermission();
    if (!micOk) {
      toast(
        "Microphone permission blocked — allow mic for this app in Windows Privacy → Microphone, then try again",
        "err"
      );
      return;
    }

    stopRequested.current = false;
    fatalError.current = false;
    langTurn.current = 0;

    const boot = () => {
      const rec = new SR();
      // Alternate EN / BN engines across restarts so either language is accepted.
      const langs = ["en-US", "bn-BD"] as const;
      rec.lang = langs[langTurn.current % 2];
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 5;

      rec.onresult = (ev) => {
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const row = ev.results[i];
          if (!row?.isFinal) continue;
          const best = pickBestAlternative(row);
          if (!best) continue;
          applyFinalUtterance(best.transcript, best.confidence);
        }
      };

      rec.onerror = (ev) => {
        const code = String(ev?.error || "");
        if (code === "aborted") return;
        if (FATAL_SPEECH_ERRORS.has(code) || code === "not-allowed") {
          fatalError.current = true;
          stopRequested.current = true;
        }
        if (code === "no-speech") return;
        if (code === "audio-capture") {
          toast("Microphone unavailable — check Windows Privacy → Microphone", "err");
        } else if (code === "not-allowed" || code === "service-not-allowed") {
          toast(
            "Microphone permission blocked — allow mic for this browser, then click Mic again",
            "err"
          );
        } else if (code === "network") {
          toast(
            "Chrome speech needs network — use Clinical OS desktop for offline Windows dictation, or check your connection",
            "err"
          );
        } else if (code) {
          toast("Dictation error — click Mic to stop, then try again", "err");
          fatalError.current = true;
          stopRequested.current = true;
        }
        setListening(false);
      };

      rec.onnomatch = () => {
        toast("Didn't catch that — please repeat", "err");
      };

      rec.onend = () => {
        if (!stopRequested.current && !fatalError.current) {
          langTurn.current += 1;
          try {
            const next = new SR();
            recRef.current = next;
            // Re-bind by restarting through boot cycle — simpler: flip lang and restart same pattern
            next.lang = langs[langTurn.current % 2];
            next.continuous = true;
            next.interimResults = true;
            next.maxAlternatives = 5;
            next.onresult = rec.onresult;
            next.onerror = rec.onerror;
            next.onnomatch = rec.onnomatch;
            next.onend = rec.onend;
            next.start();
            return;
          } catch {
            /* fall through */
          }
        }
        setListening(false);
        recRef.current = null;
      };

      recRef.current = rec;
      try {
        rec.start();
      } catch {
        hardStop();
        toast("Could not start microphone", "err");
      }
    };

    setListening(true);
    boot();
    toast("Listening — speak English or বাংলা; click Mic to stop", "ok");
  }

  function toggle(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (listening) {
      hardStop();
      return;
    }
    void startRecognition();
  }

  if (!supported) {
    return (
      <button
        type="button"
        className="voice-mic"
        title="Voice dictation unavailable in this browser"
        disabled
      >
        Mic
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`voice-mic ${listening ? "listening" : ""}`}
      aria-pressed={listening}
      aria-label={label || "Dictate into this field"}
      title={
        listening
          ? "Listening… click to stop"
          : "Dictate — speak English or বাংলা (auto)"
      }
      onClick={toggle}
    >
      {listening ? "Listening" : "Mic"}
    </button>
  );
}
