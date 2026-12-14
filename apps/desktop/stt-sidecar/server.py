"""
Clinical OS local speech-to-text sidecar (faster-whisper).

Records mic audio with silence-based end-of-utterance (nothing skipped mid-phrase),
then transcribes the full clip offline.

  GET  /health
  POST /warmup
  POST /dictate       JSON { "lang": "en"|"bn"|"auto", "seconds": 14 }
  POST /dictate/stop  finish recording early (or cancel if nothing heard)

Env:
  CLINICAL_OS_STT_HOST / PORT / MODEL / DEVICE / COMPUTE
"""

from __future__ import annotations

import os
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
CHUNK_MS = 100
CHUNK = int(SAMPLE_RATE * CHUNK_MS / 1000)

INITIAL_PROMPT = (
    "Clinical prescription dictation Bangladesh. Medicines: Napa, Seclo, Amodis, "
    "Metformin, Amoxicillin, Azithromycin, Pantoprazole, Amlodipine, Paracetamol, "
    "Ibuprofen, Omeprazole, Losartan. "
    "Phrases: fever, cough, sore throat, diabetes, hypertension, after food, "
    "before food, twice daily, once daily, for five days."
)

app = FastAPI(title="Clinical OS Local STT", version="1.1.0")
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


class DictateBody(BaseModel):
    lang: str = Field(default="auto")
    seconds: float = Field(default=14, ge=3, le=45)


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


def record_pcm(max_seconds: float) -> np.ndarray:
    """
    Continuous capture until:
      - stop event (Mic clicked again), or
      - speech heard then ~0.9s silence, or
      - max_seconds reached
    Keeps the whole spoken region so Whisper sees complete phrases.
    """
    global _recording
    _stop_event.clear()
    _recording = True
    chunks: list[np.ndarray] = []
    speech_seen = False
    silence_ms = 0
    # Adaptive noise floor from first 300ms
    noise_samples: list[float] = []
    max_chunks = max(1, int(max_seconds * 1000 / CHUNK_MS))
    preroll_keep = int(300 / CHUNK_MS)  # keep quiet lead-in before first speech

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

                if i < 3:
                    noise_samples.append(level)
                    continue

                noise_floor = float(np.median(noise_samples)) if noise_samples else 0.005
                speech_thr = max(0.012, noise_floor * 3.5)

                if level >= speech_thr:
                    speech_seen = True
                    silence_ms = 0
                elif speech_seen:
                    silence_ms += CHUNK_MS
                    # End utterance after sustained silence (don't cut mid-word).
                    if silence_ms >= 900:
                        break
    finally:
        _recording = False

    if not chunks:
        return np.zeros(0, dtype=np.float32)

    pcm = np.concatenate(chunks).astype(np.float32)
    if pcm.size < SAMPLE_RATE // 5:
        return pcm

    abs_pcm = np.abs(pcm)
    thr = max(0.008, float(np.percentile(abs_pcm, 15)) * 2.5)
    idx = np.where(abs_pcm > thr)[0]
    if idx.size == 0:
        return pcm
    pad = int(SAMPLE_RATE * 0.2)
    start = max(0, int(idx[0]) - pad)
    # Keep a little preroll but not empty leading minutes
    start = max(0, min(start, max(0, int(idx[0]) - preroll_keep * CHUNK)))
    end = min(pcm.size, int(idx[-1]) + pad)
    return pcm[start:end]


def transcribe_pcm(pcm: np.ndarray, lang: Optional[str]) -> dict[str, Any]:
    if pcm.size < SAMPLE_RATE // 5:
        return {"ok": False, "transcript": "", "error": "No speech heard"}

    model = get_model()
    # Pass float32 PCM directly — avoids PyAV/wav open() quirks on some Windows builds.
    audio = np.ascontiguousarray(np.clip(pcm, -1.0, 1.0), dtype=np.float32)
    segments, info = model.transcribe(
        audio,
        language=lang,
        beam_size=5,
        best_of=5,
        vad_filter=True,
        vad_parameters=dict(
            min_silence_duration_ms=350,
            speech_pad_ms=200,
        ),
        condition_on_previous_text=True,
        initial_prompt=INITIAL_PROMPT,
        temperature=0.0,
        without_timestamps=True,
    )
    parts: list[str] = []
    for seg in segments:
        text = (seg.text or "").strip()
        if text:
            parts.append(text)
    transcript = " ".join(parts).strip()
    # Drop Whisper hallucination on silence
    low = transcript.lower().rstrip(".")
    if low in {"thanks for watching", "thank you", "you", "thanks"}:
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
    return {
        "ok": True,
        "engine": "faster-whisper",
        "model": MODEL_NAME,
        "ready": _model is not None,
        "recording": _recording,
        "model_error": _model_error,
        "sample_rate": SAMPLE_RATE,
        "version": "1.1.0",
    }


@app.post("/warmup")
def warmup() -> dict[str, Any]:
    try:
        get_model()
        return {"ok": True, "model": MODEL_NAME, "ready": True}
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
        return result
    finally:
        _busy.release()
        _stop_event.clear()


def _warmup_async() -> None:
    try:
        get_model()
    except Exception as ex:  # noqa: BLE001
        print(f"[clinical-os-stt] background warmup failed: {ex}", flush=True)


def main() -> None:
    import uvicorn

    threading.Thread(target=_warmup_async, name="stt-warmup", daemon=True).start()
    print(
        f"[clinical-os-stt] listening on http://{HOST}:{PORT} "
        f"model={MODEL_NAME} device={DEVICE}",
        flush=True,
    )
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")


if __name__ == "__main__":
    main()
