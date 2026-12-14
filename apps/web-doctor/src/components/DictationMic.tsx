import { useEffect, useRef, useState, type MouseEvent } from "react";
import {
  dictationLangLabel,
  loadDictationLang,
  saveDictationLang,
  toggleDictationLang,
  type DictationLang,
} from "../lib/dictationLang";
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
  /** Prefer a language for this field (e.g. advice BN → bn-BD) without changing global prefs. */
  preferLang?: DictationLang;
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

export function DictationMic({
  mode = "text",
  value = "",
  onTranscript,
  label,
  preferLang,
}: Props) {
  const { toast } = useToast();
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<DictationLang>(() => preferLang || loadDictationLang());
  const recRef = useRef<SpeechRec | null>(null);
  const stopRequested = useRef(false);
  const fatalError = useRef(false);
  const valueRef = useRef(value);
  const langRef = useRef(lang);
  const modeRef = useRef(mode);
  // Electron always prefers Windows SAPI; Web Speech alone is enough in Chrome.
  const supported = hasDesktopDictate() || !!getSpeechRecognition();
  const allowed = getOrgPublicCached().features.dictation;

  useEffect(() => {
    valueRef.current = value;
  }, [value]);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    if (preferLang) setLang(preferLang);
  }, [preferLang]);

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

  function cycleLang(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const next = toggleDictationLang(lang);
    setLang(next);
    if (!preferLang) saveDictationLang(next);
    toast(
      next === "bn-BD"
        ? "Dictation · বাংলা — keep speaking clearly; Shift+click to switch"
        : "Dictation · English — keep speaking clearly; Shift+click to switch",
      "ok"
    );
  }

  function followLangFromTranscript(text: string) {
    // Web Speech allows only one lang engine — never run EN+BN together.
    // After a good capture, follow the script so the next restart matches the speaker.
    if (/[\u0980-\u09FF]/.test(text)) {
      if (langRef.current !== "bn-BD") {
        langRef.current = "bn-BD";
        setLang("bn-BD");
        if (!preferLang) saveDictationLang("bn-BD");
      }
    } else if (/[A-Za-z]{3,}/.test(text)) {
      if (langRef.current !== "en-US") {
        langRef.current = "en-US";
        setLang("en-US");
        if (!preferLang) saveDictationLang("en-US");
      }
    }
  }

  function applyFinalUtterance(raw: string, confidence: number) {
    if (confidence < MIN_SPEECH_CONFIDENCE) {
      toast("Unclear speech — please repeat a bit slower", "err");
      return;
    }
    const repaired = repairClinicalTranscript(raw, langRef.current);
    followLangFromTranscript(repaired);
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
    toast(
      langRef.current.toLowerCase().startsWith("bn")
        ? "Listening — speak now (Chrome/Edge speech · বাংলা)"
        : "Listening — speak clearly (Chrome/Edge speech, same as browser Mic)",
      "ok"
    );
    try {
      const result = await dictate({ lang: langRef.current, seconds: 10 });
      if (stopRequested.current) return true;
      if (!result?.ok || !result.transcript?.trim()) {
        toast(result?.error || "No speech heard — click Mic and speak again", "err");
        return true;
      }
      const viaSapi = String(result.engine || "").includes("sapi");
      // Chrome/Edge returns real confidence-ish quality; SAPI is weaker — still accept.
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
    // Electron Chromium Web Speech almost always fails with "network" (Google STT is Chrome-only).
    // Never fall through to Web Speech inside the desktop shell — Windows SAPI only.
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
    const rec = new SR();
    rec.lang = langRef.current;
    // Continuous catches longer phrases; we only commit finals.
    // Fatal errors must set stopRequested so onend does not restart forever.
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
      if (code === "no-speech") {
        // Common end-of-utterance signal in continuous mode — do not spam; allow restart.
        return;
      }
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
        // Unknown errors: stop the restart loop to avoid toast storms.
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
        try {
          // Keep a single engine; refresh lang in case script-follow switched EN↔BN.
          rec.lang = langRef.current;
          rec.start();
          return;
        } catch {
          /* fall through */
        }
      }
      setListening(false);
      recRef.current = null;
    };

    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
      toast(
        langRef.current === "bn-BD"
          ? "Listening (বাংলা) — click Mic to stop"
          : "Listening — speak clearly; click Mic to stop",
        "ok"
      );
    } catch {
      hardStop();
      toast("Could not start microphone", "err");
    }
  }

  function toggle(e: MouseEvent) {
    if (e.shiftKey) {
      cycleLang(e);
      return;
    }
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
          : `Dictate (${dictationLangLabel(lang)}) — speak clearly. Shift+click switches English / বাংলা if needed.`
      }
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(e);
      }}
    >
      {listening ? "Listening" : "Mic"}
    </button>
  );
}
