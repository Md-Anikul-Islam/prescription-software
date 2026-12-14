"""
Clinical OS local speech-to-text sidecar (faster-whisper) v1.2.

Enhancements over v1.1:
  - Live mic level / phase via GET /dictate/status (UI can show Hearing…)
  - Soft gain normalize so quiet headsets still transcribe
  - Min speech before silence-end (won't cut short drug names)
  - Clinical lexicon post-repair (Napa, Metformin, … + BN phrases)
  - Stricter no-speech / hallucination filters
  - Energy retry without VAD if first pass empty

  GET  /health
  GET  /dictate/status
  POST /warmup
  POST /dictate       JSON { "lang": "en"|"bn"|"auto", "seconds": 16 }
  POST /dictate/stop
"""

from __future__ import annotations

import os
import re
import threading
import time
from typing import Any, Optional

import numpy as np
import sounddevice as sd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

HOST = os.environ.get("CLINICAL_OS_STT_HOST", "127.0.0.1")
PORT = int(os.environ.get("CLINICAL_OS_STT_PORT", "8765"))
MODEL_NAME = os.environ.get("CLINICAL_OS_STT_MODEL", "small")
DEVICE = os.environ.get("CLINICAL_OS_STT_DEVICE", "auto")
COMPUTE = os.environ.get("CLINICAL_OS_STT_COMPUTE", "default")
SAMPLE_RATE = 16_000
CHUNK_MS = 80
CHUNK = int(SAMPLE_RATE * CHUNK_MS / 1000)
# Don't allow silence-end until this much real speech was heard.
MIN_SPEECH_MS = 450
# End utterance after this much quiet (long enough not to clip "Paracetamol").
SILENCE_END_MS = 1_050
VERSION = "1.2.1"

INITIAL_PROMPT = (
    "Bangladesh clinic prescription dictation. "
    "Important brand: Seclo (say Seclo — not cyclo, not psycho, not circle). "
    "Seclo is omeprazole. Also: Napa, Amodis, Losec, Amoxil, Maxpro, Serglex, "
    "Metformin, Amoxicillin, Azithromycin, Pantoprazole, Esomeprazole, "
    "Amlodipine, Losartan, Atorvastatin, Rosuvastatin, Paracetamol, Ibuprofen, "
    "Diclofenac, Omeprazole, Montelukast, Salbutamol, Cetirizine, Fexofenadine, "
    "Ciprofloxacin, Levofloxacin, Metronidazole, Clopidogrel, Aspirin. "
    "Say: fever, cough, sore throat, headache, diabetes, hypertension, asthma, "
    "after food, before food, with meals, twice daily, once daily, three times daily, "
    "for five days, for seven days. "
    "Bangla: জ্বর, কাশি, মাথাব্যথা, খাবারের পরে, খাবারের আগে, দিনে দুবার।"
)

# Whisper hotwords (supported by recent faster-whisper) — bias decoding toward brands.
HOTWORDS = "Seclo Napa Amodis Losec Maxpro Serglex Amoxil Metformin Paracetamol Pantoprazole"

# Canonical BD brands for fuzzy short-utterance rescue (cyclo → Seclo).
BD_BRANDS = (
    "Seclo",
    "Napa",
    "Amodis",
    "Losec",
    "Amoxil",
    "Maxpro",
    "Sertex",
    "Metformin",
    "Paracetamol",
    "Pantoprazole",
    "Omeprazole",
    "Amlodipine",
    "Azithromycin",
    "Amoxicillin",
)

# Common mic mishears → clinical spellings (applied after Whisper).
CLINICAL_FIXES: list[tuple[re.Pattern[str], str]] = [
    # Seclo — Whisper almost always writes "cyclo" / "sicklo" for BD pronunciation
    (
        re.compile(
            r"\b(?:cyclo|sicklo|seeklo|siclo|seklo|ceklo|sucklo|siklo|syclo|"
            r"see\s*clo|sea\s*clo|c\s*clo|psycho|circle|cycloo?)\b",
            re.I,
        ),
        "Seclo",
    ),
    (re.compile(r"\bseclo\b", re.I), "Seclo"),
    # Napa
    (re.compile(r"\b(?:napa|napper|napha|knapper|neighbour)\b", re.I), "Napa"),
    # Amodis
    (re.compile(r"\b(?:amodis|a\s*modest|amodas|amodes|our\s*modest)\b", re.I), "Amodis"),
    (re.compile(r"\blosec\b", re.I), "Losec"),
    (re.compile(r"\bmetaformin\b|\bmetforman\b|\bmet\s*formin\b", re.I), "Metformin"),
    (re.compile(r"\bamox[iy]cill?in\b|\bamoxycillin\b", re.I), "Amoxicillin"),
    (re.compile(r"\bom[ei]prazol(?:e)?\b", re.I), "Omeprazole"),
    (re.compile(r"\bpant[oa]prazol(?:e)?\b", re.I), "Pantoprazole"),
    (re.compile(r"\besom[ei]prazol(?:e)?\b", re.I), "Esomeprazole"),
    (re.compile(r"\bibuprofin\b", re.I), "Ibuprofen"),
    (re.compile(r"\bdiclofenack?\b", re.I), "Diclofenac"),
    (re.compile(r"\bazithro(?:mycin)?\b", re.I), "Azithromycin"),
    (re.compile(r"\bcipro(?:floxacin)?\b", re.I), "Ciprofloxacin"),
    (re.compile(r"\bamlodipin(?:e)?\b", re.I), "Amlodipine"),
    (re.compile(r"\bparacetam[oa]l\b|\bacetaminophen\b", re.I), "Paracetamol"),
    (re.compile(r"\btwice\s*a\s*day\b", re.I), "twice daily"),
    (re.compile(r"\bonce\s*a\s*day\b", re.I), "once daily"),
    (re.compile(r"\bafter\s*the\s*food\b", re.I), "after food"),
    (re.compile(r"\bbefore\s*the\s*food\b", re.I), "before food"),
    (re.compile(r"\bhigh\s*b\.?\s*p\.?\b", re.I), "hypertension"),
    (re.compile(r"\bblood\s*pressure\b", re.I), "blood pressure"),
]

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
    "phase": "idle",  # idle | listening | hearing | transcribing
    "level": 0.0,
    "speech": False,
    "elapsed_ms": 0,
    "partial": "",
}


class DictateBody(BaseModel):
    lang: str = Field(default="auto")
    seconds: float = Field(default=16, ge=3, le=45)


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
    """Raise quiet headset levels without clipping peaks."""
    if pcm.size == 0:
        return pcm
    peak = float(np.max(np.abs(pcm)))
    if peak < 1e-4:
        return pcm
    # Target peak ~0.85; never amplify more than 12x (noise floor).
    gain = min(12.0, 0.85 / peak)
    if gain <= 1.05:
        return pcm
    return np.clip(pcm * gain, -1.0, 1.0).astype(np.float32)


def _norm_token(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def _edit_distance(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            ins = cur[j - 1] + 1
            delete = prev[j] + 1
            sub = prev[j - 1] + (0 if ca == cb else 1)
            cur.append(min(ins, delete, sub))
        prev = cur
    return prev[-1]


def fuzzy_brand(token: str) -> Optional[str]:
    """Map short Whisper tokens (e.g. cyclo) onto nearest BD brand."""
    n = _norm_token(token)
    if len(n) < 3 or len(n) > 18:
        return None
    # Hard overrides — highest-frequency BD chamber mishears
    hard = {
        "cyclo": "Seclo",
        "sicklo": "Seclo",
        "seeklo": "Seclo",
        "siclo": "Seclo",
        "seklo": "Seclo",
        "ceklo": "Seclo",
        "siklo": "Seclo",
        "syclo": "Seclo",
        "psycho": "Seclo",
        "circle": "Seclo",
        "seclo": "Seclo",
        "napper": "Napa",
        "napha": "Napa",
        "napa": "Napa",
        "amodis": "Amodis",
        "amodas": "Amodis",
        "amodes": "Amodis",
    }
    if n in hard:
        return hard[n]
    best: Optional[str] = None
    best_d = 99
    for brand in BD_BRANDS:
        bn = _norm_token(brand)
        d = _edit_distance(n, bn)
        # Allow 1–2 edits for short brands (Seclo↔cyclo is 2: s↔c, e↔y… actually
        # seclo vs cyclo: s/c, e/y → 2). Cap relative to length.
        limit = 1 if len(bn) <= 4 else 2
        if d <= limit and d < best_d:
            best_d = d
            best = brand
    return best


def repair_clinical(text: str) -> str:
    t = re.sub(r"\s{2,}", " ", (text or "").strip())
    t = re.sub(r"\b(\w+)(?:\s+\1\b)+", r"\1", t, flags=re.I)
    for pat, rep in CLINICAL_FIXES:
        t = pat.sub(rep, t)
    # Fuzzy rescue per token (fixes cyclo→Seclo when regex missed)
    parts = t.split()
    out: list[str] = []
    for p in parts:
        core = re.sub(r"^[^\w]+|[^\w]+$", "", p)
        hit = fuzzy_brand(core) if core else None
        if hit:
            # Keep surrounding punctuation if any
            out.append(p.replace(core, hit) if core in p else hit)
        else:
            out.append(p)
    return " ".join(out).strip()


def record_pcm(max_seconds: float) -> np.ndarray:
    """
    Continuous capture until stop / silence-after-speech / max seconds.
    Publishes live level for UI polling.
    """
    global _recording
    _stop_event.clear()
    _recording = True
    _set_live(phase="listening", level=0.0, speech=False, elapsed_ms=0, partial="")
    chunks: list[np.ndarray] = []
    speech_seen = False
    speech_ms = 0
    silence_ms = 0
    noise_samples: list[float] = []
    max_chunks = max(1, int(max_seconds * 1000 / CHUNK_MS))
    t0 = time.time()

    try:
        with sd.InputStream(
            samplerate=SAMPLE_RATE,
            channels=1,
            dtype="float32",
            blocksize=CHUNK,
        ) as stream:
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
    finally:
        _recording = False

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


def _run_whisper(audio: np.ndarray, lang: Optional[str], use_vad: bool) -> tuple[str, Any]:
    model = get_model()
    kwargs: dict[str, Any] = dict(
        language=lang,
        beam_size=5,
        best_of=5,
        vad_filter=use_vad,
        condition_on_previous_text=True,
        initial_prompt=INITIAL_PROMPT,
        temperature=0.0,
        compression_ratio_threshold=2.6,
        log_prob_threshold=-0.85,
        no_speech_threshold=0.55,
        without_timestamps=True,
    )
    if use_vad:
        kwargs["vad_parameters"] = dict(min_silence_duration_ms=320, speech_pad_ms=220)
    # Bias toward BD brands when this faster-whisper build supports hotwords.
    try:
        import inspect

        if "hotwords" in inspect.signature(model.transcribe).parameters:
            kwargs["hotwords"] = HOTWORDS
    except Exception:
        pass
    segments, info = model.transcribe(audio, **kwargs)
    parts: list[str] = []
    for seg in segments:
        text = (seg.text or "").strip()
        if text:
            parts.append(text)
    return " ".join(parts).strip(), info


def transcribe_pcm(pcm: np.ndarray, lang: Optional[str]) -> dict[str, Any]:
    if pcm.size < SAMPLE_RATE // 5:
        return {"ok": False, "transcript": "", "error": "No speech heard"}

    _set_live(phase="transcribing", speech=False)
    audio = np.ascontiguousarray(np.clip(pcm, -1.0, 1.0), dtype=np.float32)
    energy = float(np.sqrt(np.mean(np.square(audio))))

    transcript, info = _run_whisper(audio, lang, use_vad=True)
    # Quiet but non-empty clip: retry without VAD so short drug names aren't dropped.
    if not transcript and energy > 0.008:
        transcript, info = _run_whisper(audio, lang, use_vad=False)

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
    }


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
        try:
            result = transcribe_pcm(pcm, lang)
        except Exception as ex:  # noqa: BLE001
            _set_live(phase="idle", level=0.0, speech=False)
            return {
                "ok": False,
                "transcript": "",
                "error": f"Transcription failed: {ex}",
                "engine": "faster-whisper",
                "fallback": True,
            }
        result["engine"] = "faster-whisper"
        result["elapsed_ms"] = int((time.time() - t0) * 1000)
        result["seconds"] = seconds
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
        if _get_live().get("phase") == "transcribing":
            _set_live(phase="idle")


def _warmup_async() -> None:
    try:
        get_model()
    except Exception as ex:  # noqa: BLE001
        print(f"[clinical-os-stt] background warmup failed: {ex}", flush=True)


def main() -> None:
    import uvicorn

    threading.Thread(target=_warmup_async, name="stt-warmup", daemon=True).start()
    print(
        f"[clinical-os-stt] v{VERSION} listening on http://{HOST}:{PORT} "
        f"model={MODEL_NAME} device={DEVICE}",
        flush=True,
    )
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")


if __name__ == "__main__":
    main()
