# Desktop bundled runtime (self-contained)

Clinical OS desktop must **not** depend on the client PC having Python or Ollama installed.

Populate this folder before packaging / local full AI:

```powershell
# From repo root — Python + STT wheels + portable Ollama (~minutes to hours)
powershell -File scripts/prepare-desktop-runtime.ps1

# Also pre-download Whisper + Qwen weights into runtime (large; for store builds)
powershell -File scripts/prepare-desktop-runtime.ps1 -WithModels
```

Layout after prepare:

```
runtime/
  python/          # embeddable CPython 3.12 + site-packages (faster-whisper, …)
  ollama/          # ollama.exe + libs (portable zip)
  models/
    whisper/       # HF cache for faster-whisper
    ollama/        # OLLAMA_MODELS blobs for qwen3:4b-instruct
```

`electron-builder` copies `runtime/**` into `extraResources`. At boot the app prefers these paths over any system install.
