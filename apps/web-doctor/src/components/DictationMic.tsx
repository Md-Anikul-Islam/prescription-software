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
  polishMedicineSearchLocal,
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

export type SttFieldMode = "clinical" | "name" | "intake" | "chrome" | "drug";

type Props = {
  mode?: DictationMode;
  /**
   * Voice engine:
   * - drug → English medicine search uses Whisper + Ollama; Bangla uses Chrome/Edge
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
  t = t.replace(/(.)\1{2,}/gu, "$1$1");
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
  const startingRef = useRef(false);
  const [localSttOk, setLocalSttOk] = useState(false);
  // Electron IPC, medicine Whisper sidecar (same PC), or Chrome/Edge Web Speech.
  const medicineWhisper = sttMode === "drug";
  const supported =
    hasDesktopDictate() || (medicineWhisper && localSttOk) || !!getSpeechRecognition();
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
  useEffect(() => {
    if (isElectronShell() || sttMode !== "drug") {
      setLocalSttOk(false);
      return;
    }
    let cancelled = false;
    void probeLocalStt().then((ok) => {
      if (!cancelled) setLocalSttOk(ok);
    });
    const id = window.setInterval(() => {
      void probeLocalStt(true).then((ok) => {
        if (!cancelled) setLocalSttOk(ok);
      });
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [sttMode]);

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
          if (!st?.ok) return;
          if (st.phase === "hearing" || st.speech) setLivePhase("Hearing");
          else if (st.phase === "transcribing") setLivePhase("Transcribing");
          else if (st.phase === "listening") setLivePhase("Listening");
        } catch {
          /* ignore */
        }
      })();
    }, 200);
  }

  function hardStop() {
    stopRequested.current = true;
    // Only medicine Whisper sessions talk to the sidecar. Chrome/Edge fields must not.
    if (sttModeRef.current === "drug") {
      try {
        void window.clinicalOSDesktop?.dictateStop?.();
      } catch {
        /* ignore */
      }
    }
    if (usingLocalHttp.current) {
      void localDictateStop();
      usingLocalHttp.current = false;
    }
    try {
      recRef.current?.abort?.();
      recRef.current?.stop();
    } catch {
      /* ignore */
    }
    recRef.current = null;
    clearStatusPoll();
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

  function applyFinalUtterance(raw: string, confidence: number) {
    if (confidence < MIN_SPEECH_CONFIDENCE) {
      toast("Unclear speech — please repeat a bit slower", "err");
      return;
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

  function usesMedicineWhisper(): boolean {
    return sttModeRef.current === "drug" && !langRef.current.toLowerCase().startsWith("bn");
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
    try {
      const result = await dictate({
        lang: langRef.current,
        seconds: medicine ? 8 : 7,
        // Desktop gate: only mode=drug may enter Whisper. Everything else is Chrome/Edge.
        mode: medicine ? "drug" : "chrome",
      });
      if (stopRequested.current && !result?.transcript?.trim()) return true;
      if (!result?.ok || !result.transcript?.trim()) {
        toast(result?.error || "No speech heard — click Mic and speak again", "err");
        return true;
      }
      const engine = String(result.engine || "");
      const viaLocal = engine.includes("whisper");
      const viaChrome = engine.includes("web-speech");
      const viaSapi = engine.includes("sapi");
      const viaOllama = engine.includes("ollama");
      // Local Whisper / Chrome BN are high-confidence; skip harsh gate.
      applyFinalUtterance(result.transcript, viaLocal || viaChrome ? 0.95 : viaSapi ? 0.85 : 0.92);
      toast(
        viaChrome
          ? wantBn
            ? "Dictation captured (Chrome/Edge · বাংলা)"
            : "Dictation captured (Chrome/Edge)"
          : viaLocal
            ? viaOllama
              ? "Dictation captured (Whisper + Ollama)"
              : "Dictation captured (local Whisper)"
            : viaSapi
              ? "Dictation captured (Windows offline)"
              : "Dictation captured",
        "ok"
      );
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Desktop dictation failed", "err");
    } finally {
      clearStatusPoll();
      setListening(false);
      recRef.current = null;
    }
    return true;
  }

  /** Web medicine search only. Every other field uses Chrome/Edge Web Speech. */
  async function startLocalHttpDictation() {
    if (!usesMedicineWhisper()) return false;
    const up = await probeLocalStt(true);
    if (!up) {
      setLocalSttOk(false);
      return false;
    }
    setLocalSttOk(true);
    usingLocalHttp.current = true;
    stopRequested.current = false;
    fatalError.current = false;
    setListening(true);
    startStatusPoll(true);
    toast("Listening (Whisper · medicine) — say the brand clearly, then pause", "ok");
    try {
      const result = await dictateOnceLocal({
        lang: langRef.current,
        seconds: 8,
        mode: "clinical",
      });
      if (stopRequested.current && !result?.transcript?.trim()) return true;
      if (!result?.ok || !result.transcript?.trim()) {
        const err = result?.error || "No speech heard — click Mic and speak again";
        // Mic/device failure → fall through to browser Web Speech.
        if (
          result?.fallback ||
          /microphone|device\s*-?\d+|querying device|record failed|audio.?capture/i.test(err)
        ) {
          return false;
        }
        toast(err, "err");
        return true;
      }
      const polished = await polishMedicineSearchLocal(result.transcript);
      applyFinalUtterance(polished.text, 0.95);
      toast(
        polished.polished
          ? "Dictation captured (Whisper + Ollama)"
          : "Dictation captured (local Whisper)",
        "ok"
      );
    } catch (ex) {
      const msg = ex instanceof Error ? ex.message : "Local Whisper dictation failed";
      if (/microphone|device\s*-?\d+|querying device|record failed|audio.?capture/i.test(msg)) {
        return false;
      }
      toast(msg, "err");
    } finally {
      usingLocalHttp.current = false;
      clearStatusPoll();
      setListening(false);
      recRef.current = null;
    }
    return true;
  }

  async function startRecognition() {
    if (startingRef.current || listening) return;
    startingRef.current = true;
    try {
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

    // Browser medicine search on the same PC: Whisper sidecar, then Ollama polish.
    if (usesMedicineWhisper() && (await startLocalHttpDictation())) return;

    const SR = getSpeechRecognition();
    if (!SR) {
      toast(
        usesMedicineWhisper()
          ? "Medicine voice needs local Whisper (Desktop or start-local-stt.ps1) or Chrome/Edge"
          : "Voice dictation needs Chrome or Edge (Web Speech). Open this panel in Chrome/Edge, or use the Clinical OS desktop app",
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

  const langTag = dictationLangLabel(lang);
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
          ? medicineWhisper && (hasDesktopDictate() || localSttOk) && lang !== "bn-BD"
            ? `${listeningLabel} (Whisper · medicine)… click Mic to finish`
            : "Listening (Chrome/Edge)… click to stop"
          : medicineWhisper
            ? `Medicine voice (${lang}) — Whisper + Ollama · Shift+click EN/BN`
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
