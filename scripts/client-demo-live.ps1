#Requires -Version 5.1
<#
.SYNOPSIS
  Bring up client-demo visit surfaces.

.NOTES
  Use on branch `client-demo` when the client is present.
  - Assistant: FULL product (web + desktop) including Mic / voice spelling
  - Doctor + Admin: starter / incomplete surfaces only (still under development)

  CRITICAL: Electron must prefer Vite over leftover `apps/*/dist` builds.
  Without CLINICAL_OS_PREFER_VITE=1 + CLINICAL_OS_DOCTOR_STARTER=1, ENTRY=assistant
  loads the full doctor workbench from dist and shows the client the advanced product.
#>
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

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

Write-Host "Starting client-demo live surfaces..." -ForegroundColor Green
Write-Host "  Assistant = FULL (voice) · Doctor/Admin = STARTER only (no full dist)" -ForegroundColor Yellow

Start-RepoJob "API :3001" (Join-Path $root "apps\api") "npm run start:dev"
Start-Sleep -Seconds 2
Start-RepoJob "Doctor starter :5177" (Join-Path $root "apps\web-doctor") "npm run dev"
Start-RepoJob "Admin starter :5173" (Join-Path $root "apps\web-admin") "npm run dev"
Start-RepoJob "Assistant FULL :5174" (Join-Path $root "apps\web-assistant") "npm run dev"

Start-Sleep -Seconds 5
Set-Location (Join-Path $root "apps\desktop")
npm run build:main

# Prefer Vite :517x over leftover full product dist/; doctor beside assistant stays starter.
$env:CLINICAL_OS_PREFER_VITE = "1"
$env:CLINICAL_OS_DOCTOR_STARTER = "1"
$env:CLINICAL_OS_DOCTOR_UI = "vite"
$env:CLINICAL_OS_ENTRY = "assistant"
Remove-Item Env:CLINICAL_OS_URL -ErrorAction SilentlyContinue
npm run start

Write-Host @"

Client demo windows
-------------------
  Assistant (FULL)  → Electron panel + http://127.0.0.1:5174/
  Doctor (starter)  → Electron main → http://127.0.0.1:5177/#/starter
  Admin (starter)   → http://127.0.0.1:5173/

Demo login (assistant): assistant@clinicalos.local / Assistant123!

"@ -ForegroundColor Yellow
