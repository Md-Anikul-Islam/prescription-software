# Build a self-contained desktop AI runtime (no system Python / Ollama required).
#
#   powershell -File scripts/prepare-desktop-runtime.ps1
#   powershell -File scripts/prepare-desktop-runtime.ps1 -WithModels
#
param(
  [switch]$WithModels,
  [switch]$SkipOllama,
  [switch]$SkipPython,
  [string]$PythonVersion = "3.12.6",
  [string]$OllamaVersion = "0.40.22",
  [string]$WhisperModel = "small",
  [string]$LlmModel = "qwen3:4b-instruct"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Runtime = Join-Path $Root "apps\desktop\runtime"
$PyDir = Join-Path $Runtime "python"
$OllamaDir = Join-Path $Runtime "ollama"
$WhisperCache = Join-Path $Runtime "models\whisper"
$OllamaModels = Join-Path $Runtime "models\ollama"
$SidecarReq = Join-Path $Root "apps\desktop\stt-sidecar\requirements.txt"
$Staging = Join-Path $Runtime "_staging"
New-Item -ItemType Directory -Force -Path $Runtime, $Staging, $WhisperCache, $OllamaModels | Out-Null

function Get-File([string]$Url, [string]$Dest) {
  if ((Test-Path $Dest) -and (Get-Item $Dest).Length -gt 1MB) {
    Write-Host "  using cached $(Split-Path $Dest -Leaf)"
    return
  }
  Write-Host "  downloading $Url"
  Invoke-WebRequest -Uri $Url -OutFile $Dest -UseBasicParsing
}

if (-not $SkipPython) {
  Write-Host "== Embeddable Python $PythonVersion =="
  $pyZip = Join-Path $Staging "python-embed.zip"
  $pyUrl = "https://www.python.org/ftp/python/$PythonVersion/python-$PythonVersion-embed-amd64.zip"
  Get-File $pyUrl $pyZip

  if (-not (Test-Path (Join-Path $PyDir "python.exe"))) {
    if (Test-Path $PyDir) { Remove-Item $PyDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $PyDir | Out-Null
    Expand-Archive -Path $pyZip -DestinationPath $PyDir -Force
  }

  $pth = Get-ChildItem $PyDir -Filter "python*._pth" | Select-Object -First 1
  if ($pth) {
    $lines = Get-Content $pth.FullName
    $out = @()
    foreach ($line in $lines) {
      if ($line -match '^\s*#\s*import\s+site') { $out += "import site" }
      elseif ($line -match '^\s*import\s+site') { $out += "import site" }
      else { $out += $line }
    }
    if ($out -notcontains "import site") { $out += "import site" }
    if ($out -notcontains "Lib\site-packages") { $out += "Lib\site-packages" }
    Set-Content -Path $pth.FullName -Value $out -Encoding ascii
  }

  $getPip = Join-Path $Staging "get-pip.py"
  Get-File "https://bootstrap.pypa.io/get-pip.py" $getPip
  $pyExe = Join-Path $PyDir "python.exe"
  Write-Host "  ensuring pip…"
  & $pyExe $getPip --no-warn-script-location 2>$null | Out-Null
  Write-Host "  pip install STT requirements…"
  & $pyExe -m pip install --upgrade pip --no-warn-script-location | Out-Null
  & $pyExe -m pip install -r $SidecarReq --no-warn-script-location
  if ($LASTEXITCODE -ne 0) { throw "pip install STT requirements failed" }

  # sounddevice needs PortAudio DLL — pip wheel usually bundles; verify import.
  & $pyExe -c "import faster_whisper, fastapi, sounddevice; print('python-stt-ok')"
  if ($LASTEXITCODE -ne 0) { throw "bundled Python STT imports failed" }
  Write-Host "  Python runtime OK: $pyExe"
}

if (-not $SkipOllama) {
  Write-Host "== Portable Ollama $OllamaVersion =="
  $ollamaZip = Join-Path $Staging "ollama-windows-amd64.zip"
  $ollamaUrl = "https://github.com/ollama/ollama/releases/download/v$OllamaVersion/ollama-windows-amd64.zip"
  Get-File $ollamaUrl $ollamaZip
  if (-not (Test-Path (Join-Path $OllamaDir "ollama.exe"))) {
    if (Test-Path $OllamaDir) { Remove-Item $OllamaDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $OllamaDir | Out-Null
    Expand-Archive -Path $ollamaZip -DestinationPath $OllamaDir -Force
    # Zip may nest a single folder
    $nested = Get-ChildItem $OllamaDir -Directory | Select-Object -First 1
    if ($nested -and -not (Test-Path (Join-Path $OllamaDir "ollama.exe"))) {
      Get-ChildItem $nested.FullName | Move-Item -Destination $OllamaDir -Force
    }
  }
  if (-not (Test-Path (Join-Path $OllamaDir "ollama.exe"))) {
    throw "ollama.exe missing after extract"
  }
  Write-Host "  Ollama OK: $(Join-Path $OllamaDir 'ollama.exe')"
}

if ($WithModels) {
  Write-Host "== Pre-download models =="
  if (-not $SkipPython) {
    $pyExe = Join-Path $PyDir "python.exe"
    $env:HF_HOME = $WhisperCache
    $env:HUGGINGFACE_HUB_CACHE = Join-Path $WhisperCache "hub"
    Write-Host "  Whisper model '$WhisperModel' → $WhisperCache"
    & $pyExe -c @"
from faster_whisper import WhisperModel
m = WhisperModel('$WhisperModel', device='cpu', compute_type='int8')
print('whisper-ok', '$WhisperModel')
"@
    if ($LASTEXITCODE -ne 0) { throw "Whisper model download failed" }
  }

  if (-not $SkipOllama) {
    $ollamaExe = Join-Path $OllamaDir "ollama.exe"
    $env:OLLAMA_MODELS = $OllamaModels
    $env:OLLAMA_HOST = "127.0.0.1:11435"
    Write-Host "  starting bundled ollama serve for pull…"
    $serve = Start-Process -FilePath $ollamaExe -ArgumentList "serve" -PassThru -WindowStyle Hidden
    Start-Sleep -Seconds 4
    try {
      Write-Host "  pulling $LlmModel into $OllamaModels …"
      & $ollamaExe pull $LlmModel
      if ($LASTEXITCODE -ne 0) { throw "ollama pull failed" }
    } finally {
      try { Stop-Process -Id $serve.Id -Force -ErrorAction SilentlyContinue } catch {}
      Remove-Item Env:OLLAMA_HOST -ErrorAction SilentlyContinue
    }
  }
}

# Marker for electron / docs
@{
  preparedAt = (Get-Date).ToString("o")
  python = -not $SkipPython
  ollama = -not $SkipOllama
  withModels = [bool]$WithModels
  whisperModel = $WhisperModel
  llmModel = $LlmModel
} | ConvertTo-Json | Set-Content (Join-Path $Runtime "runtime-manifest.json") -Encoding utf8

Write-Host "DONE. Runtime at $Runtime"
Write-Host "Next: npm run dist:win --prefix apps/desktop  (includes runtime via extraResources)"
