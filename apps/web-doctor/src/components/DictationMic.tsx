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
  dictateOnceLocal,
  localDictateStatus,
  localDictateStop,
  probeLocalStt,
} from "../lib/localStt";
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
import { alertVoiceOffline, isVoiceNetworkError, requireVoiceOnline } from "../lib/voiceOnline";

export type SttFieldMode = "clinical" | "name" | "intake" | "chrome" | "drug";

type Props = {
  mode?: DictationMode;
  /**
   * Voice engine:
   * - drug → medicine search always uses Whisper + Ollama
   * - every other mode (clinical, name, intake, chrome, default) → Chrome/Edge for EN and BN
   */
  sttMode?: SttFieldMode;
  /** Current controlled value (for append on text fields). */
  value?: string;
  onTranscript: (next: string) => void;
  label?: string;
  /** Prefer a language for this field (e.g. advice BN → bn-BD) without changing global prefs. */
  preferLang?: DictationLang;
};

function lightTranscriptRepair(transcript: string): string {
  let t = transcript.trim();
  if (!t) return t;
  t = t.replace(/\b(\w+)(?:\s+\1\b)+/gi, "$1");
  t = t.replace(/([\u0980-\u09FF]+)(?:\s+\1)+/g, "$1");
  t = t.replace(/([^\d\u09E6-\u09EF])\1{2,}/gu, "$1$1");
  return t.replace(/\s{2,}/g, " ").trim();
}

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
  sttMode = "chrome",
  value = "",
  onTranscript,
  label,
  preferLang,
}: Props) {
  const { toast } = useToast();
  const [listening, setListening] = useState(false);
  const [livePhase, setLivePhase] = useState("");
  const [lang, setLang] = useState<DictationLang>(() => preferLang || loadDictationLang());
  const recRef = useRef<SpeechRec | null>(null);
  const stopRequested = useRef(false);
  const fatalError = useRef(false);
  const valueRef = useRef(value);
  const langRef = useRef(lang);
  const modeRef = useRef(mode);
  const sttModeRef = useRef(sttMode);
  const statusTimer = useRef<number | null>(null);
  const usingLocalHttp = useRef(false);
  const usingDesktop = useRef(false);
  const startingRef = useRef(false);
  const selfRef = useRef({});
  // Electron IPC, medicine Whisper sidecar (same PC), or Chrome/Edge Web Speech.
  const medicineWhisper = sttMode === "drug";
  const supported = hasDesktopDictate() || medicineWhisper || !!getSpeechRecognition();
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
    sttModeRef.current = sttMode;
  }, [sttMode]);
  useEffect(() => {
    if (preferLang) setLang(preferLang);
  }, [preferLang]);

  function clearStatusPoll() {
    if (statusTimer.current != null) {
      window.clearInterval(statusTimer.current);
      statusTimer.current = null;
    }
    setLivePhase("");
  }

  function startStatusPoll(preferLocalHttp: boolean) {
    clearStatusPoll();
    statusTimer.current = window.setInterval(() => {
      void (async () => {
        try {
          const st = preferLocalHttp
            ? await localDictateStatus()
            : await window.clinicalOSDesktop?.dictateStatus?.();
          if (!st?.ok || statusTimer.current == null) return;
          if (st.phase === "hearing" || st.speech) setLivePhase("Hearing");
          else if (st.phase === "transcribing") setLivePhase("Transcribing");
          else if (st.phase === "interpreting") setLivePhase("Matching");
          else if (st.phase === "listening") setLivePhase("Listening");
        } catch {
          /* ignore */
        }
      })();
    }, 200);
  }

  function hardStop() {
    stopRequested.current = true;
    // Only the Mic that owns a running capture may end it.
    if (usingDesktop.current) {
      try {
        void window.clinicalOSDesktop?.dictateStop?.();
      } catch {
        /* ignore */
      }
      return;
    }
    if (usingLocalHttp.current) {
      void localDictateStop();
      return;
    }
    const rec = recRef.current;
    recRef.current = null;
    try {
      rec?.abort?.();
      rec?.stop();
    } catch {
      /* ignore */
    }
    clearStatusPoll();
    setListening(false);
  }

  useEffect(() => {
    const onGlobalStop = (e: Event) => {
      if ((e as CustomEvent).detail === selfRef.current) return;
      hardStop();
    };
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
    if (medicineWhisper) {
      toast("Medicine voice uses English brand and generic names", "ok");
      return;
    }
    if (listening) hardStop();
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

  function applyFinalUtterance(raw: string, confidence: number): boolean {
    if (sttModeRef.current === "drug") {
      // Already interpreted by Ollama against the formulary; a new search replaces the old one.
      const next = raw.trim();
      onTranscript(next);
      valueRef.current = next;
      return true;
    }
    if (confidence < MIN_SPEECH_CONFIDENCE) {
      toast("Unclear speech — please repeat a bit slower", "err");
      return false;
    }
    const skipDrugRepair =
      sttModeRef.current === "intake" || sttModeRef.current === "name";
    const repaired = skipDrugRepair
      ? lightTranscriptRepair(raw)
      : repairClinicalTranscript(raw, langRef.current);
    if (modeRef.current === "text") {
      const merged = mergeDictationChunk(valueRef.current, repaired);
      onTranscript(merged);
      valueRef.current = merged;
      return true;
    }
    const next = formatDictationValue(repaired, modeRef.current, valueRef.current);
    if (next == null) {
      toast("Could not understand that — try again", "err");
      return false;
    }
    onTranscript(next);
    valueRef.current = next;
    return true;
  }

  function usesMedicineWhisper(): boolean {
    return sttModeRef.current === "drug";
  }

  async function startDesktopNativeDictation() {
    const dictate = window.clinicalOSDesktop?.dictateOnce;
    if (!dictate) return false;
    usingLocalHttp.current = false;
    stopRequested.current = false;
    fatalError.current = false;
    setListening(true);
    const wantBn = langRef.current.toLowerCase().startsWith("bn");
    const medicine = usesMedicineWhisper();
    if (medicine) startStatusPoll(false);
    toast(
      medicine
        ? "Listening (Whisper · medicine) — say the brand clearly, then pause"
        : wantBn
          ? "Listening (Chrome/Edge · বাংলা) — speak, then pause"
          : "Listening (Chrome/Edge · English) — speak, then pause",
      "ok"
    );
    usingDesktop.current = true;
    try {
      const result = await dictate({
        lang: medicine ? "en-US" : langRef.current,
        seconds: medicine ? 8 : 10,
        // Desktop gate: only mode=drug may enter Whisper. Everything else is Chrome/Edge.
        mode: medicine ? "drug" : "chrome",
      });
      if (stopRequested.current && !result?.transcript?.trim()) return true;
      if (!result?.ok || !result.transcript?.trim()) {
        if (!medicine && isVoiceNetworkError(result?.error)) alertVoiceOffline();
        else toast(result?.error || "No speech heard — click Mic and speak again", "err");
        return true;
      }
      const engine = String(result.engine || "");
      const viaLocal = engine.includes("whisper");
      const viaChrome = engine.includes("web-speech");
      const viaSapi = engine.includes("sapi");
      const viaOllama = engine.includes("ollama");
      // Local Whisper / Chrome BN are high-confidence; skip harsh gate.
      if (!applyFinalUtterance(result.transcript, viaLocal || viaChrome ? 0.95 : viaSapi ? 0.85 : 0.92)) {
        return true;
      }
      toast(
        viaChrome
          ? wantBn
            ? "Dictation captured (Chrome/Edge · বাংলা)"
            : "Dictation captured (Chrome/Edge)"
          : viaLocal
            ? viaOllama
              ? "Dictation captured (Whisper + Ollama)"
              : "Dictation captured (Whisper · Ollama unavailable)"
            : viaSapi
              ? "Dictation captured (Windows offline)"
              : "Dictation captured",
        "ok"
      );
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Desktop dictation failed", "err");
    } finally {
      usingDesktop.current = false;
      clearStatusPoll();
      setListening(false);
      recRef.current = null;
    }
    return true;
  }

  /** Web medicine search only. Every other field uses Chrome/Edge Web Speech. */
  async function startLocalHttpDictation() {
    const up = await probeLocalStt(true);
    if (!up) {
      toast(
        "Medicine voice needs local Whisper on this PC — open the Clinical OS desktop app or run scripts/start-local-stt.ps1",
        "err"
      );
      return;
    }
    usingLocalHttp.current = true;
    stopRequested.current = false;
    fatalError.current = false;
    setListening(true);
    startStatusPoll(true);
    toast("Listening (Whisper · medicine) — say the brand clearly, then pause", "ok");
    try {
      const result = await dictateOnceLocal({ lang: "en", seconds: 8, mode: "drug" });
      if (stopRequested.current && !result?.transcript?.trim()) return;
      if (!result?.ok || !result.transcript?.trim()) {
        toast(result?.error || "No speech heard — click Mic and speak again", "err");
        return;
      }
      applyFinalUtterance(result.transcript, 0.95);
      toast(
        result.engine.includes("ollama")
          ? "Dictation captured (Whisper + Ollama)"
          : "Dictation captured (Whisper · Ollama unavailable)",
        "ok"
      );
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Local Whisper dictation failed", "err");
    } finally {
      usingLocalHttp.current = false;
      clearStatusPoll();
      setListening(false);
      recRef.current = null;
    }
  }

  async function startRecognition() {
    if (startingRef.current || listening) return;
    startingRef.current = true;
    // One Mic at a time: end any other field that is still listening.
    window.dispatchEvent(new CustomEvent("cos:stop-dictation", { detail: selfRef.current }));
    try {
      // Medicine voice runs on this PC; every other Mic needs the internet.
      if (!usesMedicineWhisper() && !(await requireVoiceOnline())) return;
      await startRecognitionInner();
    } finally {
      startingRef.current = false;
    }
  }

  async function startRecognitionInner() {
    // Electron Chromium Web Speech almost always fails with "network" (Google STT is Chrome-only).
    // Never fall through to Web Speech inside the desktop shell — IPC / Whisper / SAPI only.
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

    // Browser medicine search on the same PC: Whisper sidecar with Ollama interpretation.
    if (usesMedicineWhisper()) {
      await startLocalHttpDictation();
      return;
    }

    const SR = getSpeechRecognition();
    if (!SR) {
      toast(
        "Voice dictation needs Chrome or Edge (Web Speech). Open this panel in Chrome/Edge, or use the Clinical OS desktop app",
        "err"
      );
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
      if (recRef.current !== rec) return;
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const row = ev.results[i];
        if (!row?.isFinal) continue;
        const best = pickBestAlternative(row);
        if (!best) continue;
        applyFinalUtterance(best.transcript, best.confidence);
      }
    };

    rec.onerror = (ev) => {
      if (recRef.current !== rec) return;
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
        alertVoiceOffline();
      } else if (code) {
        toast("Dictation error — click Mic to stop, then try again", "err");
        // Unknown errors: stop the restart loop to avoid toast storms.
        fatalError.current = true;
        stopRequested.current = true;
      }
      setListening(false);
    };

    rec.onnomatch = () => {
      if (recRef.current !== rec) return;
      toast("Didn't catch that — please repeat", "err");
    };

    rec.onend = () => {
      // A late end event from an earlier session must not touch the current one.
      if (recRef.current !== rec) return;
      if (!stopRequested.current && !fatalError.current) {
        try {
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

  const langTag = dictationLangLabel(medicineWhisper ? "en-US" : lang);
  const listeningLabel = livePhase || "Listening";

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
          ? medicineWhisper
            ? `${listeningLabel} (Whisper · medicine)… click Mic to finish`
            : "Listening (Chrome/Edge)… click to stop"
          : medicineWhisper
            ? "Medicine voice — Whisper + Ollama"
            : `Dictate (${lang}) — Chrome/Edge · Shift+click EN/BN`
      }
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(e);
      }}
    >
      {listening ? listeningLabel : `Mic·${langTag}`}
    </button>
  );
}
