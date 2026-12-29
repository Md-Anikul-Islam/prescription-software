# Start Clinical OS local Whisper STT sidecar (faster-whisper).
# Usage:
#   powershell -File scripts/start-local-stt.ps1
#   powershell -File scripts/start-local-stt.ps1 -Install
#   powershell -File scripts/start-local-stt.ps1 -Warmup
param(
  [switch]$Install,
  [switch]$Warmup,
  [string]$Model = $(if ($env:CLINICAL_OS_STT_MODEL) { $env:CLINICAL_OS_STT_MODEL } else { "small" }),
  [int]$Port = $(if ($env:CLINICAL_OS_STT_PORT) { [int]$env:CLINICAL_OS_STT_PORT } else { 8765 })
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Sidecar = Join-Path $Root "apps\desktop\stt-sidecar"
$Req = Join-Path $Sidecar "requirements.txt"
$Server = Join-Path $Sidecar "server.py"

if (-not (Test-Path $Server)) {
  throw "STT sidecar missing: $Server"
}

# faster-whisper needs onnxruntime wheels — prefer 3.11/3.12 (not 3.13+ yet).
function Resolve-Python {
  if ($env:CLINICAL_OS_STT_PYTHON -and (Test-Path $env:CLINICAL_OS_STT_PYTHON)) {
    return @{ Exe = $env:CLINICAL_OS_STT_PYTHON; Args = @() }
  }
  $bundled = Join-Path $Root "apps\desktop\runtime\python\python.exe"
  if (-not $Install -and (Test-Path $bundled)) {
    return @{ Exe = $bundled; Args = @() }
  }
  $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
  if ($pyLauncher) {
    foreach ($ver in @("3.12", "3.11", "3.10")) {
      & py "-$ver" -c "import sys; print(sys.executable)" 2>$null | Out-Null
      if ($LASTEXITCODE -eq 0) {
        return @{ Exe = $pyLauncher.Source; Args = @("-$ver") }
      }
    }
  }
  foreach ($c in @("python", "python3")) {
    $cmd = Get-Command $c -ErrorAction SilentlyContinue
    if ($cmd) { return @{ Exe = $cmd.Source; Args = @() } }
  }
  throw "Python 3.10–3.12 required for local STT (onnxruntime). Install 3.12 or set CLINICAL_OS_STT_PYTHON."
}

$PyInfo = Resolve-Python
$Py = $PyInfo.Exe
$PyArgs = $PyInfo.Args
Write-Host "Python: $Py $($PyArgs -join ' ')"
Write-Host "Sidecar: $Sidecar"
Write-Host "Model: $Model  Port: $Port"

function Invoke-Py {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
  & $Py @PyArgs @Rest
  return $LASTEXITCODE
}

if ($Install) {
  Write-Host "Installing STT dependencies…"
  $code = Invoke-Py -m pip install -r $Req
  if ($code -ne 0) { throw "pip install failed" }
}

$env:CLINICAL_OS_STT_MODEL = $Model
$env:CLINICAL_OS_STT_PORT = "$Port"
$env:CLINICAL_OS_STT_HOST = "127.0.0.1"
$whisperCache = Join-Path $Root "apps\desktop\runtime\models\whisper"
if (-not $env:HF_HOME -and (Test-Path $whisperCache)) {
  $env:HF_HOME = $whisperCache
  $env:HUGGINGFACE_HUB_CACHE = Join-Path $whisperCache "hub"
}

if ($Warmup) {
  Write-Host "Starting server and warming model (first run downloads weights)…"
  $argList = @($PyArgs + @($Server) | Where-Object { $_ -ne $null -and $_ -ne "" })
  $proc = Start-Process -FilePath $Py -ArgumentList $argList -WorkingDirectory $Sidecar -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 2
  $ok = $false
  $ports = @($Port)
  if ($Port -eq 8765) { $ports += 18765 }
  for ($i = 0; $i -lt 90 -and -not $ok; $i++) {
    foreach ($p in $ports) {
      try {
        $h = Invoke-RestMethod -Uri "http://127.0.0.1:$p/health" -TimeoutSec 2
        if ($h.ok -and $h.engine -eq "faster-whisper") {
          Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$p/warmup" -TimeoutSec 600 | Out-Null
          $Port = $p
          $ok = $true
          break
        }
      } catch {}
    }
    if (-not $ok) { Start-Sleep -Seconds 2 }
  }
  if (-not $ok) {
    try { Stop-Process -Id $proc.Id -Force } catch {}
    throw "STT warmup failed — check Python deps and network for first model download."
  }
  Write-Host "Warmup OK. Server PID $($proc.Id) on :$Port"
  return
}

Write-Host "Starting local STT on http://127.0.0.1:$Port …"
Set-Location $Sidecar
Invoke-Py $Server
