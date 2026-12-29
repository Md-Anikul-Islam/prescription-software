# Smoke formulary drug-name catch-up (lexicon repair; no mic required).
param(
  [int]$Port = 8765,
  [switch]$OfflineOnly
)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$sidecar = Join-Path $root "apps\desktop\stt-sidecar"
$catalog = Join-Path $sidecar "data\drug_catalog.json"

if (-not (Test-Path $catalog)) {
  Write-Host "Catalog missing — exporting from medicines DB…"
  node (Join-Path $root "scripts\export-stt-drug-catalog.mjs")
}

$py = $null
foreach ($c in @("C:\Python312\python.exe", "C:\Python311\python.exe", "python")) {
  if ($c -eq "python") { $py = $c; break }
  if (Test-Path $c) { $py = $c; break }
}
if (-not $py) { throw "Python not found" }

Push-Location $sidecar
try {
  & $py "smoke_drug_catalog.py"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}

if ($OfflineOnly) { exit 0 }

$base = "http://127.0.0.1:$Port"
$h = $null
try { $h = Invoke-RestMethod -Uri "$base/health" -TimeoutSec 3 } catch {}
if ($h.engine -ne "faster-whisper" -and $Port -eq 8765) {
  $base = "http://127.0.0.1:18765"
  try { $h = Invoke-RestMethod -Uri "$base/health" -TimeoutSec 3 } catch { $h = $null }
}
if ($h.engine -ne "faster-whisper") {
  Write-Host "Sidecar not up on :$Port — offline lexicon PASS only."
  exit 0
}

Write-Host ("sidecar v{0} catalog={1}" -f $h.version, ($h.drugCatalog | ConvertTo-Json -Compress))
$body = @{ text = "give faxo and cyclo twenty" } | ConvertTo-Json
$r = Invoke-RestMethod -Method Post -Uri "$base/repair" -Body $body -ContentType "application/json" -TimeoutSec 10
Write-Host ("repair => {0}" -f $r.text)
if ($r.text -notmatch "Fexo" -or $r.text -notmatch "Seclo") {
  Write-Host "FAIL live /repair"
  exit 1
}
Write-Host "PASS live /repair"
$body = @{ text = "Tablet faxo 120 mg." } | ConvertTo-Json
$r = Invoke-RestMethod -Method Post -Uri "$base/interpret" -Body $body -ContentType "application/json" -TimeoutSec 60
Write-Host ("interpret => {0} (ollama={1})" -f $r.text, $r.llm)
if ($r.text -ne "Fexo") {
  Write-Host "FAIL live /interpret"
  exit 1
}
Write-Host "PASS live /interpret"
exit 0
