# Smoke-test Clinical OS local STT sidecar.
param(
  [int]$Port = 8765,
  [switch]$WarmupOnly
)

$ErrorActionPreference = "Stop"
$base = "http://127.0.0.1:$Port"

Write-Host "Health…"
$h = $null
try { $h = Invoke-RestMethod -Uri "$base/health" -TimeoutSec 5 } catch {}
if ($h.engine -ne "faster-whisper" -and $Port -eq 8765) {
  $base = "http://127.0.0.1:18765"
  $h = Invoke-RestMethod -Uri "$base/health" -TimeoutSec 5
}
$h | ConvertTo-Json -Compress

if (-not $h.ready) {
  Write-Host "Warmup (may download model)…"
  Invoke-RestMethod -Method Post -Uri "$base/warmup" -TimeoutSec 600 | ConvertTo-Json -Compress
}

if ($WarmupOnly) {
  Write-Host "Warmup-only done."
  exit 0
}

Write-Host "Dictate 4s (speak now if mic available)…"
$body = @{ lang = "en"; seconds = 4; mode = "drug" } | ConvertTo-Json
$r = Invoke-RestMethod -Method Post -Uri "$base/dictate" -Body $body -ContentType "application/json" -TimeoutSec 120
$r | ConvertTo-Json -Compress
if ($r.ok -and $r.transcript) {
  Write-Host "PASS: got transcript"
  exit 0
}
if ($r.error -match "No speech|Unclear speech|one medicine name") {
  Write-Host "PASS: API OK (no speech in room — expected in CI)"
  exit 0
}
Write-Host "FAIL: $($r.error)"
exit 1
