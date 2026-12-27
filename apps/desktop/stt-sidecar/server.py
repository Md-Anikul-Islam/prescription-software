"""
Clinical OS local speech-to-text sidecar (faster-whisper) v1.4.

Pronunciation: clinical_lexicon.py loads formulary drug_catalog.json, biases
Whisper (prompt + hotwords), and fuzzy-repairs spoken brands to DGDA spellings.

  GET  /health
  GET  /dictate/status
  POST /warmup
  POST /repair        JSON { "text": "faxo 120" }  — lexicon catch-up only
  POST /dictate       JSON { "lang": "en"|"bn"|"auto", "seconds": 16 }
  POST /dictate/stop
"""

from __future__ import annotations

import os
import re
import sys
import threading
import time
from typing import Any, Optional

# Embeddable Windows Python uses isolated/safe_path mode (see python312._pth),
# so the script directory is NOT on sys.path — local modules would fail to import.
_SIDECAR_DIR = os.path.dirname(os.path.abspath(__file__))
if _SIDECAR_DIR not in sys.path:
    sys.path.insert(0, _SIDECAR_DIR)

import numpy as np
import sounddevice as sd
from clinical_lexicon import (
    build_hotwords,
    build_initial_prompt,
    catalog_stats,
    repair_clinical,
)
from medicine_interpret import FILLER as MEDICINE_FILLER, interpret as interpret_medicine, warm_ollama
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

HOST = os.environ.get("CLINICAL_OS_STT_HOST", "127.0.0.1")
PORT = int(os.environ.get("CLINICAL_OS_STT_PORT", "8765"))
MODEL_NAME = os.environ.get("CLINICAL_OS_STT_MODEL", "small")
DEVICE = os.environ.get("CLINICAL_OS_STT_DEVICE", "auto")
COMPUTE = os.environ.get("CLINICAL_OS_STT_COMPUTE", "default")
# beam 1 ≈ several× faster on CPU than beam/best_of 5; drug repair still runs after.
BEAM_SIZE = max(1, min(5, int(os.environ.get("CLINICAL_OS_STT_BEAM", "1"))))
SAMPLE_RATE = 16_000
CHUNK_MS = 80
CHUNK = int(SAMPLE_RATE * CHUNK_MS / 1000)
MIN_SPEECH_MS = 350
# End utterance sooner after the doctor pauses (was 1050ms — felt like lag).
SILENCE_END_MS = max(400, min(2000, int(os.environ.get("CLINICAL_OS_STT_SILENCE_MS", "600"))))
VERSION = "1.5.0"
# Used when another program already holds the default port.
ALT_PORT = 18765

NAME_PROMPT = (
    "Bangladesh patient full name in English letters only. "
    "Spellings: Rahman, Hossain, Chowdhury, Ahmed, Karim, Morshed, Islam, Khan, Akter, Begum."
)[:180]

# Keep SHORT — long Bangla example lists bias Whisper into syllable loops (নেনেনে…).
BN_PROMPT = "বাংলাদেশি ক্লিনিক উপদেশ। শুধু বাংলা অক্ষরে লিখুন।"[:120]

INITIAL_PROMPT = build_initial_prompt()
HOTWORDS = build_hotwords()
# Neutral on purpose: a list of brand names here gets echoed back on room noise.
DRUG_PROMPT = "One medicine name."
# Below this Whisper is guessing from background noise.
DRUG_MIN_LOGPROB = float(os.environ.get("CLINICAL_OS_STT_DRUG_MIN_LOGPROB", "-1.05"))

HALLUCINATIONS = {
    "thanks for watching",
    "thank you",
    "thanks",
    "you",
    "subscribe",
    "like and subscribe",
    ".",
    "",
}

app = FastAPI(title="Clinical OS Local STT", version=VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_model = None
_model_lock = threading.Lock()
_model_error: Optional[str] = None
_busy = threading.Lock()
_stop_event = threading.Event()
_recording = False
_live_lock = threading.Lock()
_live: dict[str, Any] = {
    "phase": "idle",
    "level": 0.0,
    "speech": False,
    "elapsed_ms": 0,
    "partial": "",
}


class DictateBody(BaseModel):
    lang: str = Field(default="auto")
    seconds: float = Field(default=16, ge=3, le=45)
    # name = patient Name field (no drug fuzzy — that was mangling BD names into brands)
    # clinical = Rx / vitals / complaint style
    mode: str = Field(default="auto")


class RepairBody(BaseModel):
    text: str = Field(default="")


class InterpretBody(BaseModel):
    text: str = Field(default="")
    llm: bool = Field(default=True)


def _set_live(**kwargs: Any) -> None:
    with _live_lock:
        _live.update(kwargs)


def _get_live() -> dict[str, Any]:
    with _live_lock:
        return dict(_live)


def _resolve_device_compute() -> tuple[str, str]:
    device = DEVICE
    compute = COMPUTE
    if device == "auto":
        try:
            import torch  # type: ignore

            device = "cuda" if torch.cuda.is_available() else "cpu"
        except Exception:
            device = "cpu"
    if compute == "default":
        compute = "float16" if device == "cuda" else "int8"
    return device, compute


def get_model():
    global _model, _model_error
    if _model is not None:
        return _model
    with _model_lock:
        if _model is not None:
            return _model
        try:
            from faster_whisper import WhisperModel

            device, compute = _resolve_device_compute()
            print(
                f"[clinical-os-stt] loading model={MODEL_NAME} device={device} compute={compute}",
                flush=True,
            )
            _model = WhisperModel(MODEL_NAME, device=device, compute_type=compute)
            _model_error = None
            print("[clinical-os-stt] model ready", flush=True)
            return _model
        except Exception as ex:  # noqa: BLE001
            _model_error = str(ex)
            print(f"[clinical-os-stt] model load failed: {ex}", flush=True)
            raise


def map_lang(lang: str) -> Optional[str]:
    v = (lang or "auto").strip().lower()
    if not v or v in ("auto", "both"):
        return None
    if v.startswith("bn"):
        return "bn"
    if v.startswith("en"):
        return "en"
    return None


def _rms(chunk: np.ndarray) -> float:
    if chunk.size == 0:
        return 0.0
    return float(np.sqrt(np.mean(np.square(chunk), dtype=np.float64)))


def soft_normalize(pcm: np.ndarray) -> np.ndarray:
    if pcm.size == 0:
        return pcm
    peak = float(np.max(np.abs(pcm)))
    if peak < 1e-4:
        return pcm
    gain = min(12.0, 0.85 / peak)
    if gain <= 1.05:
        return pcm
    return np.clip(pcm * gain, -1.0, 1.0).astype(np.float32)


def _default_input_device() -> Optional[int]:
    """PortAudio default input index, or None when unset / invalid (-1)."""
    try:
        default = sd.default.device
        din = default[0] if isinstance(default, (list, tuple)) else default
        if din is None:
            return None
        idx = int(din)
        return idx if idx >= 0 else None
    except Exception:
        return None


def list_input_devices() -> list[Optional[int]]:
    """
    Candidate mic devices for InputStream.
    Prefer env override, then PortAudio default, then first non-WDM-KS input.
    `None` means “let PortAudio pick” (often more reliable than a stale index).
    """
    env = (os.environ.get("CLINICAL_OS_STT_INPUT_DEVICE") or "").strip()
    if env != "":
        try:
            return [int(env)]
        except ValueError:
            pass

    ordered: list[Optional[int]] = [None]
    din = _default_input_device()
    if din is not None:
        ordered.append(din)

    try:
        for i, d in enumerate(sd.query_devices()):
            if int(d.get("max_input_channels") or 0) <= 0:
                continue
            # WDM-KS often rejects blocking InputStream on Windows.
            if int(d.get("hostapi") or 0) == 3:
                continue
            if i not in ordered:
                ordered.append(i)
    except Exception as ex:  # noqa: BLE001
        print(f"[clinical-os-stt] query_devices failed: {ex}", flush=True)

    return ordered


def _record_pcm_on_device(device: Optional[int], max_seconds: float) -> np.ndarray:
    chunks: list[np.ndarray] = []
    speech_seen = False
    speech_ms = 0
    silence_ms = 0
    noise_samples: list[float] = []
    max_chunks = max(1, int(max_seconds * 1000 / CHUNK_MS))
    t0 = time.time()

    kwargs: dict[str, Any] = {
        "samplerate": SAMPLE_RATE,
        "channels": 1,
        "dtype": "float32",
        "blocksize": CHUNK,
    }
    if device is not None:
        kwargs["device"] = device

    with sd.InputStream(**kwargs) as stream:
        for i in range(max_chunks):
            if _stop_event.is_set():
                break
            data, _overflowed = stream.read(CHUNK)
            chunk = np.squeeze(data).astype(np.float32)
            chunks.append(chunk)
            level = _rms(chunk)
            elapsed = int((time.time() - t0) * 1000)

            if i < 4:
                noise_samples.append(level)
                _set_live(
                    phase="listening",
                    level=round(min(1.0, level * 8), 3),
                    speech=False,
                    elapsed_ms=elapsed,
                )
                continue

            noise_floor = float(np.median(noise_samples)) if noise_samples else 0.005
            speech_thr = max(0.010, noise_floor * 3.2)

            if level >= speech_thr:
                speech_seen = True
                speech_ms += CHUNK_MS
                silence_ms = 0
                _set_live(
                    phase="hearing",
                    level=round(min(1.0, level * 8), 3),
                    speech=True,
                    elapsed_ms=elapsed,
                )
            else:
                _set_live(
                    phase="hearing" if speech_seen else "listening",
                    level=round(min(1.0, level * 8), 3),
                    speech=False,
                    elapsed_ms=elapsed,
                )
                if speech_seen and speech_ms >= MIN_SPEECH_MS:
                    silence_ms += CHUNK_MS
                    if silence_ms >= SILENCE_END_MS:
                        break

    if not chunks:
        return np.zeros(0, dtype=np.float32)

    pcm = np.concatenate(chunks).astype(np.float32)
    if pcm.size < SAMPLE_RATE // 5:
        return pcm

    abs_pcm = np.abs(pcm)
    thr = max(0.007, float(np.percentile(abs_pcm, 12)) * 2.2)
    idx = np.where(abs_pcm > thr)[0]
    if idx.size == 0:
        return pcm
    pad = int(SAMPLE_RATE * 0.25)
    start = max(0, int(idx[0]) - pad)
    end = min(pcm.size, int(idx[-1]) + pad)
    return soft_normalize(pcm[start:end])


def record_pcm(max_seconds: float) -> np.ndarray:
    """Capture mic PCM; retry alternate devices when PortAudio default is -1 / busy."""
    global _recording
    _stop_event.clear()
    _recording = True
    _set_live(phase="listening", level=0.0, speech=False, elapsed_ms=0, partial="")
    last_err: Optional[BaseException] = None
    try:
        for device in list_input_devices():
            try:
                return _record_pcm_on_device(device, max_seconds)
            except Exception as ex:  # noqa: BLE001
                last_err = ex
                print(
                    f"[clinical-os-stt] mic open failed device={device!r}: {ex}",
                    flush=True,
                )
                continue
        if last_err is not None:
            raise last_err
        raise RuntimeError("No microphone input device available")
    finally:
        _recording = False


def _has_bengali(text: str) -> bool:
    return any("\u0980" <= ch <= "\u09FF" for ch in (text or ""))


def _collapse_repetitions(text: str) -> str:
    """Kill Whisper decode loops: নেনেনেনে… / blah blah blah blah."""
    t = (text or "").strip()
    if not t:
        return t
    # Same Unicode grapheme cluster-ish char run (নেনেনে → নেনে)
    t = re.sub(r"(\D)\1{2,}", lambda m: m.group(1) * 2, t)
    # 2–4 char blocks repeated without spaces (নেনেনেনেনেনে → নে)
    for n in (4, 3, 2):
        t = re.sub(rf"(.{{{n}}})\1{{2,}}", r"\1", t)
    # Spaced token stutter
    t = re.sub(r"\b(\S+)(?:\s+\1){2,}\b", r"\1", t)
    return re.sub(r"\s{2,}", " ", t).strip()


def _is_loop_hallucination(text: str) -> bool:
    """True when transcript is mostly one syllable/char looping (classic Whisper fail)."""
    raw = (text or "").strip()
    if len(raw) < 10:
        return False
    collapsed = _collapse_repetitions(raw)
    if len(raw) >= 16 and len(collapsed) <= max(4, int(len(raw) * 0.28)):
        return True
    letters = [c for c in raw if c.isalpha() or ("\u0980" <= c <= "\u09FF")]
    if len(letters) >= 12:
        from collections import Counter

        top_n = Counter(letters).most_common(1)[0][1]
        if top_n / len(letters) >= 0.42:
            return True
    return False


def _run_whisper(
    audio: np.ndarray,
    lang: Optional[str],
    use_vad: bool,
    *,
    use_prompt: bool = True,
    use_hotwords: bool = True,
    mode: str = "auto",
) -> tuple[str, Any]:
    model = get_model()
    is_name = (mode or "").strip().lower() == "name"
    is_drug = (mode or "").strip().lower() in ("drug", "clinical")
    is_bn = (lang or "") == "bn"
    # BN / drug: slightly wider beam; loops caught by compression + sanitize.
    beam = max(BEAM_SIZE, 3) if is_bn else (max(BEAM_SIZE, 2) if (is_name or is_drug) else BEAM_SIZE)
    is_search = (mode or "").strip().lower() == "drug"
    if is_name:
        prompt = NAME_PROMPT
    elif is_search:
        prompt = DRUG_PROMPT
    elif is_bn:
        prompt = BN_PROMPT
    else:
        prompt = INITIAL_PROMPT
    # Stricter compression on BN — default 2.4+ lets syllable loops through.
    compression = 1.85 if is_bn else 2.6
    no_speech = 0.62 if is_bn else 0.55
    kwargs: dict[str, Any] = dict(
        # Force bn/en when Mic language is set — auto often picks English for BD accents.
        language=lang or ("en" if is_name else None),
        beam_size=beam,
        best_of=beam,
        vad_filter=use_vad,
        # Short clinic phrases — previous-text conditioning adds latency and loops.
        condition_on_previous_text=False,
        temperature=0.0,
        compression_ratio_threshold=compression,
        log_prob_threshold=-0.85,
        no_speech_threshold=no_speech,
        without_timestamps=True,
    )
    if use_prompt and prompt:
        # Hard cap — long prompts + audio overflow Whisper's 448 position budget.
        kwargs["initial_prompt"] = prompt[:120] if is_bn else prompt[:200 if is_search else 180]
    if use_vad:
        # BN: longer min silence so trailing noise is less likely to spawn loops.
        kwargs["vad_parameters"] = dict(
            min_silence_duration_ms=420 if is_bn else 320,
            speech_pad_ms=180 if is_bn else 220,
        )
    if is_search:
        kwargs["max_new_tokens"] = 32
    # Never bias patient names OR Bangla advice with English drug hotwords.
    if use_hotwords and not is_name and not is_bn and not is_search:
        try:
            import inspect

            if "hotwords" in inspect.signature(model.transcribe).parameters and HOTWORDS:
                # Drug Mic needs more brand bias for BD accents.
                n = 72 if is_drug else 48
                kwargs["hotwords"] = " ".join(HOTWORDS.split()[:n])
        except Exception:
            pass
    segments, info = model.transcribe(audio, **kwargs)
    parts: list[str] = []
    for seg in segments:
        text = (seg.text or "").strip()
        if is_search and float(getattr(seg, "avg_logprob", 0.0) or 0.0) < DRUG_MIN_LOGPROB:
            continue
        if text:
            parts.append(text)
    return " ".join(parts).strip(), info


def _looks_like_chatter(text: str) -> bool:
    """A medicine search is a name or two; a whole sentence is room chatter."""
    words = re.findall(r"[A-Za-z']+", text.lower())
    content = [w for w in words if w not in MEDICINE_FILLER]
    return len(content) > 4


def _title_name(text: str) -> str:
    parts = re.sub(r"\s{2,}", " ", (text or "").strip()).split()
    return " ".join(p[:1].upper() + p[1:].lower() if p else p for p in parts)


def transcribe_pcm(pcm: np.ndarray, lang: Optional[str], mode: str = "auto") -> dict[str, Any]:
    if pcm.size < SAMPLE_RATE // 5:
        return {"ok": False, "transcript": "", "error": "No speech heard"}

    _set_live(phase="transcribing", speech=False)
    audio = np.ascontiguousarray(np.clip(pcm, -1.0, 1.0), dtype=np.float32)
    energy = float(np.sqrt(np.mean(np.square(audio))))
    is_name = (mode or "").strip().lower() == "name"
    is_bn = (lang or "") == "bn"
    is_search = (mode or "").strip().lower() == "drug"

    transcript = ""
    info: Any = None
    try:
        transcript, info = _run_whisper(audio, lang, use_vad=True, mode=mode)
        if is_search:
            # No speech found by VAD means silence; a second pass would only invent words.
            if not transcript and getattr(info, "duration_after_vad", 0) <= 0:
                return {"ok": False, "transcript": "", "error": "No speech heard"}
            if not transcript:
                return {"ok": False, "transcript": "", "error": "Unclear speech — say the medicine name again"}
        elif not transcript and energy > 0.008:
            transcript, info = _run_whisper(audio, lang, use_vad=False, mode=mode)
        # Mic·BN but Latin-only output → retry once with Bangla prompt, no drug bias.
        if is_bn and transcript and not _has_bengali(transcript) and energy > 0.008:
            print("[clinical-os-stt] bn pass lacked Bangla script — retry", flush=True)
            transcript, info = _run_whisper(
                audio, "bn", use_vad=True, use_prompt=True, use_hotwords=False, mode=mode
            )
        # Syllable loop (কানেনেনেনে…) — drop prompt bias and retry lean once.
        if transcript and _is_loop_hallucination(transcript):
            print("[clinical-os-stt] repetition loop — lean retry", flush=True)
            lean_lang = "bn" if is_bn else lang
            transcript, info = _run_whisper(
                audio,
                lean_lang,
                use_vad=True,
                use_prompt=False,
                use_hotwords=False,
                mode=mode,
            )
            if transcript and _is_loop_hallucination(transcript):
                transcript = _collapse_repetitions(transcript)
                if _is_loop_hallucination(transcript) or len(transcript) < 3:
                    return {
                        "ok": False,
                        "transcript": "",
                        "error": "Unclear speech — speak a short Bangla phrase, then pause",
                    }
    except Exception as ex:  # noqa: BLE001
        # Prompt overflow / decoder glitch — retry lean (no prompt/hotwords).
        print(f"[clinical-os-stt] whisper retry lean: {ex}", flush=True)
        transcript, info = _run_whisper(
            audio,
            lang,
            use_vad=False,
            use_prompt=False,
            use_hotwords=False,
            mode=mode,
        )

    transcript = _collapse_repetitions(transcript)
    if transcript and _is_loop_hallucination(transcript):
        return {
            "ok": False,
            "transcript": "",
            "error": "Unclear speech — speak a short Bangla phrase, then pause",
        }

    if (mode or "").strip().lower() == "drug":
        heard = transcript
        low = heard.lower().rstrip(".! ")
        if low in HALLUCINATIONS or len(low) <= 1 or low == "one medicine name":
            return {"ok": False, "transcript": "", "error": "No speech heard"}
        if _looks_like_chatter(heard):
            return {"ok": False, "transcript": "", "error": "Say one medicine name, then pause"}
        _set_live(phase="interpreting", speech=False)
        found = interpret_medicine(heard)
        return {
            "ok": True,
            "transcript": found["text"],
            "heard": heard,
            "interpreted": bool(found["llm"]),
            "candidates": found["candidates"][:5],
            "language": getattr(info, "language", lang or "en"),
            "language_probability": float(getattr(info, "language_probability", 0) or 0),
            "mode": "drug",
        }

    if is_name:
        # Drug fuzzy repair must NOT run on patient names (Karim→random brand, etc.).
        transcript = _title_name(transcript)
    elif is_bn and _has_bengali(transcript):
        # Keep Bangla script — English brand fuzzy would garble উপদেশ.
        transcript = re.sub(r"\s{2,}", " ", transcript).strip()
    elif is_bn:
        # Banglish / Latin leftovers — light cleanup only (no drug fuzzy).
        transcript = re.sub(r"\s{2,}", " ", transcript).strip()
    else:
        transcript = repair_clinical(transcript)

    low = transcript.lower().rstrip(".! ")
    if low in HALLUCINATIONS or len(low) <= 1:
        return {"ok": False, "transcript": "", "error": "No speech heard"}
    if not transcript:
        return {"ok": False, "transcript": "", "error": "No speech heard"}

    return {
        "ok": True,
        "transcript": transcript,
        "language": getattr(info, "language", lang or "auto"),
        "language_probability": float(getattr(info, "language_probability", 0) or 0),
        "mode": "name" if is_name else ("bn" if is_bn else "clinical"),
    }


@app.get("/health")
def health() -> dict[str, Any]:
    live = _get_live()
    return {
        "ok": True,
        "engine": "faster-whisper",
        "model": MODEL_NAME,
        "ready": _model is not None,
        "recording": _recording,
        "model_error": _model_error,
        "sample_rate": SAMPLE_RATE,
        "version": VERSION,
        "phase": live.get("phase", "idle"),
        "drugCatalog": catalog_stats(),
    }


@app.post("/repair")
def repair(body: RepairBody) -> dict[str, Any]:
    """Lexicon-only drug-name catch-up (no mic). Used by smoke tests."""
    text = (body.text or "").strip()
    fixed = repair_clinical(text)
    return {
        "ok": True,
        "text": fixed,
        "changed": fixed != text,
        "version": VERSION,
        "drugCatalog": catalog_stats(),
    }


@app.post("/interpret")
def interpret(body: InterpretBody) -> dict[str, Any]:
    """Medicine name for a spoken phrase (formulary + Ollama). No mic."""
    found = interpret_medicine((body.text or "").strip()[:200], use_llm=body.llm)
    return {"ok": True, **found, "version": VERSION}


@app.get("/dictate/status")
def dictate_status() -> dict[str, Any]:
    live = _get_live()
    return {
        "ok": True,
        "recording": _recording,
        "ready": _model is not None,
        **live,
    }


@app.post("/warmup")
def warmup() -> dict[str, Any]:
    try:
        get_model()
        return {"ok": True, "model": MODEL_NAME, "ready": True, "version": VERSION}
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(ex)) from ex


@app.post("/dictate/stop")
def dictate_stop() -> dict[str, Any]:
    _stop_event.set()
    return {"ok": True, "recording": _recording}


@app.post("/dictate")
def dictate(body: DictateBody) -> dict[str, Any]:
    if not _busy.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Dictation already in progress")
    try:
        try:
            get_model()
        except Exception as ex:  # noqa: BLE001
            return {
                "ok": False,
                "transcript": "",
                "error": f"Local STT model failed to load: {ex}",
                "engine": "faster-whisper",
                "fallback": True,
            }

        seconds = float(body.seconds)
        lang = map_lang(body.lang)
        mode = (body.mode or "auto").strip().lower()
        if mode not in ("name", "clinical", "auto", "drug"):
            mode = "auto"
        if mode == "drug":
            lang = "en"
        t0 = time.time()
        try:
            pcm = record_pcm(seconds)
        except Exception as ex:  # noqa: BLE001
            _set_live(phase="idle", level=0.0, speech=False)
            return {
                "ok": False,
                "transcript": "",
                "error": f"Microphone record failed: {ex}",
                "engine": "faster-whisper",
                "fallback": True,
            }
        t_record = time.time()
        try:
            result = transcribe_pcm(pcm, lang, mode=mode)
        except Exception as ex:  # noqa: BLE001
            _set_live(phase="idle", level=0.0, speech=False)
            # Do NOT set fallback=True — that opens the slow Chrome helper window.
            # Lexicon repair still works on a later successful Whisper pass.
            return {
                "ok": False,
                "transcript": "",
                "error": f"Transcription failed: {ex}",
                "engine": "faster-whisper",
                "fallback": False,
            }
        t_end = time.time()
        result["engine"] = "faster-whisper+ollama" if result.get("interpreted") else "faster-whisper"
        result["elapsed_ms"] = int((t_end - t0) * 1000)
        result["record_ms"] = int((t_record - t0) * 1000)
        result["transcribe_ms"] = int((t_end - t_record) * 1000)
        result["seconds"] = seconds
        result["beam"] = BEAM_SIZE
        result["fallback"] = False
        result["version"] = VERSION
        if result.get("ok") and result.get("transcript"):
            _set_live(phase="idle", partial=str(result["transcript"])[:120], level=0.0)
        else:
            _set_live(phase="idle", level=0.0, speech=False)
        return result
    finally:
        _busy.release()
        _stop_event.clear()
        if _get_live().get("phase") in ("transcribing", "interpreting"):
            _set_live(phase="idle")


def _warmup_async() -> None:
    try:
        get_model()
    except Exception as ex:  # noqa: BLE001
        print(f"[clinical-os-stt] background warmup failed: {ex}", flush=True)


def _port_free(port: int) -> bool:
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.5)
        if probe.connect_ex((HOST, port)) == 0:
            return False
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((HOST, port))
            return True
        except OSError:
            return False


def _sidecar_at(port: int) -> bool:
    import json
    import urllib.request

    try:
        with urllib.request.urlopen(f"http://{HOST}:{port}/health", timeout=1.5) as res:
            return json.loads(res.read().decode("utf-8")).get("engine") == "faster-whisper"
    except Exception:  # noqa: BLE001
        return False


def main() -> None:
    import uvicorn

    port = PORT
    if port == 8765 and not _port_free(port) and not _sidecar_at(port) and _port_free(ALT_PORT):
        print(f"[clinical-os-stt] port {port} is taken — using {ALT_PORT}", flush=True)
        port = ALT_PORT
    threading.Thread(target=_warmup_async, name="stt-warmup", daemon=True).start()
    threading.Thread(target=warm_ollama, name="llm-warmup", daemon=True).start()
    print(
        f"[clinical-os-stt] v{VERSION} listening on http://{HOST}:{port} "
        f"model={MODEL_NAME} device={DEVICE}",
        flush=True,
    )
    uvicorn.run(app, host=HOST, port=port, log_level="info")


if __name__ == "__main__":
    main()
