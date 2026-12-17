# Smoke-test local Ollama LLM (Qwen3 4B Instruct) for Clinical OS assistant layer.
# No product wiring — latency / readiness only. Run on feat/local-ai-agent (or after merge).
param(
  [string]$Model = "qwen3:4b-instruct",
  [string]$HostUrl = "http://127.0.0.1:11434",
  [switch]$PullOnly,
  [switch]$SkipPull
)

$ErrorActionPreference = "Stop"

function Find-Ollama {
  $cmd = Get-Command ollama -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($p in @(
      "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe",
      "$env:ProgramFiles\Ollama\ollama.exe"
    )) {
    if (Test-Path $p) { return $p }
  }
  return $null
}

$ollama = Find-Ollama
if (-not $ollama) {
  Write-Host "FAIL: Ollama not found. Install from https://ollama.com/download/windows then re-run."
  exit 1
}
Write-Host "Ollama: $ollama"
& $ollama --version

# Ensure daemon is up
try {
  Invoke-RestMethod -Uri "$HostUrl/api/tags" -TimeoutSec 3 | Out-Null
} catch {
  Write-Host "Starting Ollama serve…"
  Start-Process -FilePath $ollama -ArgumentList "serve" -WindowStyle Hidden
  $deadline = (Get-Date).AddSeconds(45)
  do {
    Start-Sleep -Seconds 1
    try {
      Invoke-RestMethod -Uri "$HostUrl/api/tags" -TimeoutSec 2 | Out-Null
      break
    } catch {
      if ((Get-Date) -gt $deadline) {
        Write-Host "FAIL: Ollama API not reachable at $HostUrl"
        exit 1
      }
    }
  } while ($true)
}

if (-not $SkipPull) {
  Write-Host "Pull $Model (one-time download)…"
  $pullSw = [System.Diagnostics.Stopwatch]::StartNew()
  & $ollama pull $Model
  if ($LASTEXITCODE -ne 0) {
    Write-Host "FAIL: ollama pull exited $LASTEXITCODE"
    exit 1
  }
  $pullSw.Stop()
  Write-Host ("Pull wall time: {0:N1}s" -f $pullSw.Elapsed.TotalSeconds)
}

if ($PullOnly) {
  Write-Host "Pull-only done."
  exit 0
}

# Cold-ish generate (model may load into RAM)
$prompt = "Reply with exactly one word: pong"
$body = @{
  model   = $Model
  prompt  = $prompt
  stream  = $false
  options = @{ temperature = 0; num_predict = 16 }
} | ConvertTo-Json -Depth 5

Write-Host "Generate (tool-style short reply)…"
$genSw = [System.Diagnostics.Stopwatch]::StartNew()
$resp = Invoke-RestMethod -Method Post -Uri "$HostUrl/api/generate" -Body $body -ContentType "application/json" -TimeoutSec 300
$genSw.Stop()

$text = [string]$resp.response
$loadNs = [double]($resp.load_duration)
$evalNs = [double]($resp.eval_duration)
$totalNs = [double]($resp.total_duration)
$evalCount = [int]($resp.eval_count)

function NsToMs([double]$ns) {
  if ($ns -le 0) { return 0 }
  return [math]::Round($ns / 1e6, 1)
}

Write-Host ("response: {0}" -f $text.Trim())
Write-Host ("wall_ms: {0:N0}" -f $genSw.Elapsed.TotalMilliseconds)
Write-Host ("load_ms: {0}" -f (NsToMs $loadNs))
Write-Host ("eval_ms: {0}" -f (NsToMs $evalNs))
Write-Host ("total_ms: {0}" -f (NsToMs $totalNs))
if ($evalCount -gt 0 -and $evalNs -gt 0) {
  $tps = $evalCount / ($evalNs / 1e9)
  Write-Host ("tokens_per_sec: {0:N2}" -f $tps)
}

# Warm second call (no reload expected)
Write-Host "Generate warm (second call)…"
$warmSw = [System.Diagnostics.Stopwatch]::StartNew()
$resp2 = Invoke-RestMethod -Method Post -Uri "$HostUrl/api/generate" -Body $body -ContentType "application/json" -TimeoutSec 300
$warmSw.Stop()
Write-Host ("warm_response: {0}" -f ([string]$resp2.response).Trim())
Write-Host ("warm_wall_ms: {0:N0}" -f $warmSw.Elapsed.TotalMilliseconds)
Write-Host ("warm_total_ms: {0}" -f (NsToMs ([double]$resp2.total_duration)))

# Mini chat (assistant-layer style)
$chatBody = @{
  model    = $Model
  stream   = $false
  messages = @(
    @{
      role    = "system"
      content = "You are Clinical OS support. Explain product issues in one short sentence. Never invent drug advice."
    },
    @{
      role    = "user"
      content = "STT sidecar health ready=false. What should the doctor try?"
    }
  )
  options  = @{ temperature = 0.2; num_predict = 80 }
} | ConvertTo-Json -Depth 6

Write-Host "Chat (support wording sample)…"
$chatSw = [System.Diagnostics.Stopwatch]::StartNew()
$chat = Invoke-RestMethod -Method Post -Uri "$HostUrl/api/chat" -Body $chatBody -ContentType "application/json" -TimeoutSec 300
$chatSw.Stop()
$chatText = [string]$chat.message.content
Write-Host ("chat: {0}" -f $chatText.Trim())
Write-Host ("chat_wall_ms: {0:N0}" -f $chatSw.Elapsed.TotalMilliseconds)

if (-not $text.Trim()) {
  Write-Host "FAIL: empty generate response"
  exit 1
}

$result = [ordered]@{
  ok              = $true
  model           = $Model
  host            = $HostUrl
  at              = (Get-Date).ToString("o")
  generate_wall_ms = [int]$genSw.Elapsed.TotalMilliseconds
  generate_load_ms = [int](NsToMs $loadNs)
  generate_eval_ms = [int](NsToMs $evalNs)
  generate_total_ms = [int](NsToMs $totalNs)
  warm_wall_ms    = [int]$warmSw.Elapsed.TotalMilliseconds
  chat_wall_ms    = [int]$chatSw.Elapsed.TotalMilliseconds
  sample_generate = $text.Trim()
  sample_chat     = $chatText.Trim()
  note            = "Assistant-layer smoke only — CDSS stays rules-based; no product wiring in this pass."
}
$outDir = Join-Path (Join-Path (Split-Path $PSScriptRoot -Parent) "apps") "desktop"
$outFile = Join-Path $outDir "llm-smoke-last.json"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
($result | ConvertTo-Json -Depth 4) | Set-Content -Encoding utf8 $outFile
Write-Host "Wrote $outFile"
Write-Host "PASS: local LLM reachable"
exit 0
