#Requires -Version 5.1
<#
.SYNOPSIS
  Progressive unlock for client visits (Parts A–H from docs/CLIENT_DELIVERY_DEC31.md).

.PARAMETER Parts
  Comma-separated:
  A (doctor starter), B (admin pharma starter), C (doctor bind/workbench — unlock only),
  D (assistant FULL desk + voice — default for visits), E (prescribe/print),
  F (admin users/chambers), G (3D anatomy), H (live notify — ops).

.EXAMPLE
  powershell -File scripts/client-demo-unlock.ps1 -Parts D
  powershell -File scripts/client-demo-unlock.ps1 -Parts A,B,D
  powershell -File scripts/client-demo-unlock.ps1 -Parts A,B,C,D,E,F,G
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$Parts
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$wanted = @{}
foreach ($p in ($Parts -split "[,\s]+")) {
  $k = $p.Trim().ToUpperInvariant()
  if ($k) { $wanted[$k] = $true }
}

function Start-RepoJob([string]$Title, [string]$WorkDir, [string]$Command) {
  Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location '$WorkDir'; Write-Host '== $Title ==' -ForegroundColor Cyan; $Command"
  ) | Out-Null
}

$branch = (git -C $root rev-parse --abbrev-ref HEAD 2>$null)
if ($branch -and $branch -ne "client-demo") {
  Write-Warning "Current branch is '$branch' (expected client-demo). Continuing anyway."
}

Write-Host "Client unlock parts: $($wanted.Keys -join ', ')" -ForegroundColor Green

$needApi = $wanted.ContainsKey("B") -or $wanted.ContainsKey("C") -or $wanted.ContainsKey("D") -or $wanted.ContainsKey("E") -or $wanted.ContainsKey("F") -or $wanted.ContainsKey("G")
if ($needApi) {
  Start-RepoJob "API :3001" (Join-Path $root "apps\api") "npm run start:dev"
  Start-Sleep -Seconds 2
}

if ($wanted.ContainsKey("A") -and -not ($wanted.ContainsKey("C") -or $wanted.ContainsKey("E"))) {
  Start-RepoJob "Doctor starter :5177" (Join-Path $root "apps\web-doctor") "npm run dev"
  Start-Sleep -Seconds 4
  if (-not $wanted.ContainsKey("D")) {
    Set-Location (Join-Path $root "apps\desktop")
    npm run build:main
    $env:CLINICAL_OS_DOCTOR_UI = "vite"
    $env:CLINICAL_OS_ENTRY = "starter"
    $env:CLINICAL_OS_URL = "http://127.0.0.1:5177/#/starter"
    Start-RepoJob "Desktop starter" (Join-Path $root "apps\desktop") "npm run start:starter"
  }
}

if ($wanted.ContainsKey("C") -or $wanted.ContainsKey("E") -or $wanted.ContainsKey("G")) {
  Start-RepoJob "Doctor client :5177" (Join-Path $root "apps\web-doctor") "npm run dev:full"
  Start-Sleep -Seconds 4
  Set-Location (Join-Path $root "apps\desktop")
  npm run build:main
  $env:CLINICAL_OS_DOCTOR_UI = "vite"
  $env:CLINICAL_OS_ENTRY = if ($wanted.ContainsKey("G") -and -not ($wanted.ContainsKey("C") -or $wanted.ContainsKey("E"))) { "library" } else { "workbench" }
  $env:CLINICAL_OS_URL = if ($env:CLINICAL_OS_ENTRY -eq "library") { "http://127.0.0.1:5177/#/library" } else { "http://127.0.0.1:5177/#/workbench" }
  Start-RepoJob "Desktop doctor client" (Join-Path $root "apps\desktop") "npm run start:doctor-vite"
}

if ($wanted.ContainsKey("B") -or $wanted.ContainsKey("F")) {
  # Admin remains a reduced client surface unless Kawsar unlocks richer pages.
  Start-RepoJob "Admin starter :5173" (Join-Path $root "apps\web-admin") "npm run dev"
}

if ($wanted.ContainsKey("D")) {
  # Part D is the COMPLETE assistant (web + desktop Mic / Save spelling) — not a starter shell.
  # Doctor beside it must stay starter; never load leftover full web-doctor/dist.
  if (-not ($wanted.ContainsKey("C") -or $wanted.ContainsKey("E") -or $wanted.ContainsKey("G"))) {
    Start-RepoJob "Doctor starter :5177" (Join-Path $root "apps\web-doctor") "npm run dev"
  }
  Start-RepoJob "Assistant FULL :5174" (Join-Path $root "apps\web-assistant") "npm run dev"
  Start-Sleep -Seconds 4
  Set-Location (Join-Path $root "apps\desktop")
  npm run build:main
  $env:CLINICAL_OS_PREFER_VITE = "1"
  $env:CLINICAL_OS_DOCTOR_STARTER = "1"
  $env:CLINICAL_OS_DOCTOR_UI = "vite"
  $env:CLINICAL_OS_ENTRY = "assistant"
  Remove-Item Env:CLINICAL_OS_URL -ErrorAction SilentlyContinue
  Start-RepoJob "Desktop assistant FULL + doctor starter" (Join-Path $root "apps\desktop") "npm run start"
}

Write-Host @"

URLs (unlocked)
---------------
$(if ($wanted.ContainsKey("A") -and -not ($wanted.ContainsKey("C") -or $wanted.ContainsKey("E"))) { "  Doctor starter   http://127.0.0.1:5177/#/starter" } else { "" })
$(if ($wanted.ContainsKey("C") -or $wanted.ContainsKey("E")) { "  Doctor workbench http://127.0.0.1:5177/#/workbench" } else { "" })
$(if ($wanted.ContainsKey("B") -or $wanted.ContainsKey("F")) { "  Admin starter    http://127.0.0.1:5173/" } else { "" })
$(if ($wanted.ContainsKey("D")) { "  Assistant FULL   http://127.0.0.1:5174/  (+ Electron when live script / Part D)" } else { "" })

Part D = complete assistant (client knows this). Other panels stay incomplete unless unlocked.
See docs/CLIENT_DELIVERY_DEC31.md

"@ -ForegroundColor Yellow
