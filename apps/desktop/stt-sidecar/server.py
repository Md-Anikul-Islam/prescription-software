"""
Clinical OS local speech-to-text sidecar (faster-whisper).

Records a continuous mic buffer, then transcribes the whole clip so phrases
are not dropped between Web Speech "final" boundaries.

  GET  /health
  POST /dictate  JSON { "lang": "en"|"bn"|"auto", "seconds": 10 }

Env:
  CLINICAL_OS_STT_HOST   default 127.0.0.1
  CLINICAL_OS_STT_PORT   default 8765
  CLINICAL_OS_STT_MODEL  default small  (tiny|base|small|medium|large-v3)
  CLINICAL_OS_STT_DEVICE default auto   (auto|cpu|cuda)
  CLINICAL_OS_STT_COMPUTE default default (default|int8|float16|…)
"""

from __future__ import annotations

import os
import tempfile
import threading
import time
import wave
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

# BD clinical priming — steers Whisper toward drug / chamber vocabulary.
INITIAL_PROMPT = (
    "Clinical prescription dictation. Medicines: Napa, Seclo, Amodis, Metformin, "
    "Amoxicillin, Azithromycin, Pantoprazole, Amlodipine, Paracetamol. "
    "Terms: fever, cough, diabetes, hypertension, after food, twice daily."
)

app = FastAPI(title="Clinical OS Local STT", version="1.0.0")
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


class DictateBody(BaseModel):
    lang: str = Field(default="auto")
    seconds: float = Field(default=12, ge=3, le=45)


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
            _model = WhisperModel(MODEL_NAME, device=device, compute_type=compute)
            _model_error = None
            return _model
        except Exception as ex:  # noqa: BLE001
            _model_error = str(ex)
            raise


def map_lang(lang: str) -> Optional[str]:
    """Whisper language code, or None for auto-detect."""
    v = (lang or "auto").strip().lower()
    if not v or v in ("auto", "both"):
        return None
    if v.startswith("bn"):
        return "bn"
    if v.startswith("en"):
        return "en"
    return None


def record_pcm(seconds: float) -> np.ndarray:
    frames = int(SAMPLE_RATE * seconds)
    audio = sd.rec(frames, samplerate=SAMPLE_RATE, channels=1, dtype="float32")
    sd.wait()
    pcm = np.squeeze(audio).astype(np.float32)
    # Soft trim leading/trailing near-silence without cutting mid-phrase
    if pcm.size < SAMPLE_RATE // 4:
        return pcm
    abs_pcm = np.abs(pcm)
    thr = max(0.008, float(np.percentile(abs_pcm, 20)) * 2)
    idx = np.where(abs_pcm > thr)[0]
    if idx.size == 0:
        return pcm
    pad = int(SAMPLE_RATE * 0.15)
    start = max(0, int(idx[0]) - pad)
    end = min(pcm.size, int(idx[-1]) + pad)
    return pcm[start:end]


def transcribe_pcm(pcm: np.ndarray, lang: Optional[str]) -> dict[str, Any]:
    if pcm.size < SAMPLE_RATE // 5:
        return {"ok": False, "transcript": "", "error": "No speech heard"}

    model = get_model()
    # Write temp wav — faster-whisper accepts path reliably across versions
    fd, path = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    try:
        clipped = np.clip(pcm, -1.0, 1.0)
        pcm16 = (clipped * 32767.0).astype(np.int16)
        with wave.open(path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(SAMPLE_RATE)
            wf.writeframes(pcm16.tobytes())
        segments, info = model.transcribe(
            path,
            language=lang,
            beam_size=5,
            vad_filter=True,
            vad_parameters=dict(min_silence_duration_ms=400),
            condition_on_previous_text=True,
            initial_prompt=INITIAL_PROMPT,
            without_timestamps=False,
        )
        parts: list[str] = []
        for seg in segments:
            text = (seg.text or "").strip()
            if text:
                parts.append(text)
        transcript = " ".join(parts).strip()
        if not transcript:
            return {"ok": False, "transcript": "", "error": "No speech heard"}
        return {
            "ok": True,
            "transcript": transcript,
            "language": getattr(info, "language", lang or "auto"),
            "language_probability": float(getattr(info, "language_probability", 0) or 0),
        }
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


@app.get("/health")
def health() -> dict[str, Any]:
    ready = _model is not None
    return {
        "ok": True,
        "engine": "faster-whisper",
        "model": MODEL_NAME,
        "ready": ready,
        "model_error": _model_error,
        "sample_rate": SAMPLE_RATE,
    }


@app.post("/warmup")
def warmup() -> dict[str, Any]:
    try:
        get_model()
        return {"ok": True, "model": MODEL_NAME, "ready": True}
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=str(ex)) from ex


@app.post("/dictate")
def dictate(body: DictateBody) -> dict[str, Any]:
    if not _busy.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Dictation already in progress")
    try:
        # Ensure model is loaded before recording so first-run download
        # does not eat into the listen window.
        try:
            get_model()
        except Exception as ex:  # noqa: BLE001
            return {
                "ok": False,
                "transcript": "",
                "error": f"Local STT model failed to load: {ex}",
                "engine": "faster-whisper",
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
            }
        try:
            result = transcribe_pcm(pcm, lang)
        except Exception as ex:  # noqa: BLE001
            return {
                "ok": False,
                "transcript": "",
                "error": f"Transcription failed: {ex}",
                "engine": "faster-whisper",
            }
        result["engine"] = "faster-whisper"
        result["elapsed_ms"] = int((time.time() - t0) * 1000)
        result["seconds"] = seconds
        return result
    finally:
        _busy.release()


def main() -> None:
    import uvicorn

    print(
        f"[clinical-os-stt] listening on http://{HOST}:{PORT} "
        f"model={MODEL_NAME} device={DEVICE}",
        flush=True,
    )
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")


if __name__ == "__main__":
    main()
