#Requires -Version 5.1
<#
.SYNOPSIS
  One-shot local setup for a new contributor (Windows).

.DESCRIPTION
  Checks Node/Postgres, copies .env, optionally creates the DB role,
  installs API + Doctor + Assistant + Desktop deps, migrates and seeds.

.PARAMETER SetupDb
  Run scripts/setup-local-db.ps1 (needs postgres superuser password).

.PARAMETER SkipSeed
  Install + migrate only (skip prisma db seed — useful if seed already ran).

.PARAMETER SeedLimit
  MEDICINE_SEED_LIMIT for first seed (default 3000 = faster; 0 = full DGDA pack).

.EXAMPLE
  powershell -File scripts/bootstrap-dev.ps1 -SetupDb
#>
[CmdletBinding()]
param(
  [switch]$SetupDb,
  [switch]$SkipSeed,
  [int]$SeedLimit = 3000
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Write-Step([string]$Msg) {
  Write-Host ""
  Write-Host "== $Msg ==" -ForegroundColor Cyan
}

function Assert-Command([string]$Name, [string]$Hint) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    Write-Error "$Name not found. $Hint"
  }
}

Write-Step "Prerequisites"
Assert-Command "node" "Install Node.js 20+ LTS from https://nodejs.org/"
Assert-Command "npm" "Reinstall Node.js so npm is on PATH."
$nodeMajor = [int]((node -v) -replace '^v','' -replace '\..*','')
if ($nodeMajor -lt 20) {
  Write-Error "Node.js 20+ required (found $(node -v))."
}
Write-Host "Node $(node -v) · npm $(npm -v)" -ForegroundColor Green

$hasPsql = [bool](Get-Command psql -ErrorAction SilentlyContinue)
if ($hasPsql) {
  Write-Host "psql: $(psql --version)" -ForegroundColor Green
} else {
  Write-Warning "psql not on PATH. Install PostgreSQL and add bin to PATH (see docs/LOCAL_SETUP.md)."
  if ($SetupDb) {
    Write-Error "-SetupDb requires psql. Fix PATH, then re-run."
  }
}

Write-Step "Environment (.env)"
$envExample = Join-Path $root ".env.example"
$envFile = Join-Path $root ".env"
if (-not (Test-Path $envFile)) {
  Copy-Item $envExample $envFile
  Write-Host "Created .env from .env.example" -ForegroundColor Green
} else {
  Write-Host ".env already exists — leaving it unchanged" -ForegroundColor Yellow
}

if ($SetupDb) {
  Write-Step "PostgreSQL role + database"
  & powershell -NoProfile -File (Join-Path $root "scripts\setup-local-db.ps1")
}

Write-Step "Install packages (API, Doctor, Assistant, Desktop)"
$apps = @(
  "apps\api",
  "apps\web-doctor",
  "apps\web-assistant",
  "apps\desktop"
)
foreach ($rel in $apps) {
  $dir = Join-Path $root $rel
  Write-Host "npm install → $rel" -ForegroundColor DarkCyan
  Push-Location $dir
  try {
    npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed in $rel (exit $LASTEXITCODE)" }
  } finally {
    Pop-Location
  }
}

Write-Step "Prisma migrate"
Push-Location (Join-Path $root "apps\api")
try {
  # Root .env is what developers edit; Prisma also reads apps/api/.env if present.
  if (-not (Test-Path ".\.env") -and (Test-Path (Join-Path $root ".env"))) {
    Copy-Item (Join-Path $root ".env") ".\.env"
    Write-Host "Copied root .env → apps/api/.env" -ForegroundColor Green
  }
  npx prisma migrate deploy
  if ($LASTEXITCODE -ne 0) { throw "prisma migrate deploy failed (exit $LASTEXITCODE)" }

  if (-not $SkipSeed) {
    Write-Step "Database seed (MEDICINE_SEED_LIMIT=$SeedLimit)"
    $env:MEDICINE_SEED_LIMIT = "$SeedLimit"
    npx prisma db seed
    if ($LASTEXITCODE -ne 0) { throw "prisma db seed failed (exit $LASTEXITCODE)" }
  } else {
    Write-Host "Skipped seed (-SkipSeed)" -ForegroundColor Yellow
  }
} finally {
  Pop-Location
}

Write-Host @"

Bootstrap complete
------------------
Next (three terminals, from repo root):

  1) API
     cd apps\api
     npm run start:dev

  2) Doctor panel (browser)
     cd apps\web-doctor
     npm run dev
     → http://127.0.0.1:5177/

  3) Assistant panel (browser)
     cd apps\web-assistant
     npm run dev
     → http://127.0.0.1:5174/

Desktop Doctor + Assistant (after API is up):
  cd apps\desktop
  npm run build --prefix ../web-doctor
  npm run build --prefix ../web-assistant
  npm run build:main
  `$env:CLINICAL_OS_ENTRY = "doctor"
  `$env:CLINICAL_OS_OPEN_PANELS = "assistant"
  npm run start

Seeded logins: see README.md (doctor / assistant passwords).
Git workflow: see CONTRIBUTING.md (never push main — open a PR).
Full guide: docs/CONTRIBUTOR_SETUP.md

"@ -ForegroundColor Yellow
