#Requires -Version 5.1
<#
.SYNOPSIS
  Smoke-test the API-hosted desktop update feed without building Electron.

.DESCRIPTION
  A published feed is only read. Fake artifacts are written only when the feed
  is empty, and they are removed again afterwards.
#>
param(
  [string]$ApiUrl = "http://127.0.0.1:3001"
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$feedDir = Join-Path $repo "apps\api\uploads\desktop-updates"
$base = $ApiUrl.TrimEnd("/")

New-Item -ItemType Directory -Force -Path $feedDir | Out-Null

$ymlPath = Join-Path $feedDir "latest.yml"
$fake = -not (Test-Path $ymlPath)

# Prefer curl.exe — Invoke-WebRequest can fail in non-interactive agent shells.
function Get-FeedBytes([string]$Url, [string]$Range = "") {
  $tmp = [IO.Path]::GetTempFileName()
  if ($Range) { & curl.exe -fsSL -r $Range -o $tmp $Url } else { & curl.exe -fsSL -o $tmp $Url }
  if ($LASTEXITCODE -ne 0) { Remove-Item -Force $tmp -ErrorAction SilentlyContinue; throw "curl failed for $Url (exit $LASTEXITCODE)" }
  $bytes = [IO.File]::ReadAllBytes($tmp)
  Remove-Item -Force $tmp -ErrorAction SilentlyContinue
  return , $bytes
}

if ($fake) {
  $exeName = "ClinicalOS-Setup-0.1.0.exe"
  $exePath = Join-Path $feedDir $exeName
  # Tiny fake installer + electron-updater-shaped latest.yml
  [IO.File]::WriteAllBytes($exePath, [Text.Encoding]::UTF8.GetBytes("clinical-os-smoke-installer"))
  $sha = [Convert]::ToBase64String([Security.Cryptography.SHA512]::Create().ComputeHash([IO.File]::ReadAllBytes($exePath)))
  $yml = @"
version: 0.1.0
files:
  - url: $exeName
    sha512: $sha
    size: $((Get-Item $exePath).Length)
path: $exeName
sha512: $sha
releaseDate: '$((Get-Date).ToUniversalTime().ToString("o"))'
"@
  # UTF-8 without BOM — electron-updater / YAML parsers dislike BOM on version:
  [IO.File]::WriteAllText($ymlPath, $yml, [Text.UTF8Encoding]::new($false))
  Write-Host "Feed was empty; wrote temporary smoke artifacts → $feedDir"
}

try {
  $health = Invoke-RestMethod -Uri "$base/health" -TimeoutSec 5
  Write-Host "health: $($health | ConvertTo-Json -Compress)"

  $feed = Invoke-RestMethod -Uri "$base/releases/feed-status" -TimeoutSec 5
  Write-Host "feed-status: $($feed | ConvertTo-Json -Compress)"
  if (-not $feed.hasLatestYml) { throw "hasLatestYml=false" }
  if ($feed.PSObject.Properties.Name -contains "root") { throw "feed-status leaked disk root" }

  $ymlBytes = Get-FeedBytes "$base/updates/desktop/latest.yml"
  $ymlText = [Text.Encoding]::UTF8.GetString($ymlBytes)
  if ($ymlText -notmatch "(?m)^version:\s*(\S+)") { throw "latest.yml content missing version" }
  $version = $Matches[1]
  if ($ymlText -notmatch "(?m)^path:\s*(\S+)") { throw "latest.yml content missing path" }
  $served = $Matches[1]
  Write-Host "GET /updates/desktop/latest.yml OK ($($ymlBytes.Length) bytes, version $version)"

  $exeBytes = Get-FeedBytes "$base/updates/desktop/$served" "0-1023"
  if ($exeBytes.Length -lt 1) { throw "exe empty" }
  Write-Host "GET /updates/desktop/$served OK"

  $local = Join-Path $feedDir $served
  if ((Test-Path $local) -and $ymlText -match "(?m)^sha512:\s*(\S+)") {
    $want = $Matches[1]
    $stream = [IO.File]::OpenRead($local)
    try { $got = [Convert]::ToBase64String([Security.Cryptography.SHA512]::Create().ComputeHash($stream)) } finally { $stream.Dispose() }
    if ($got -ne $want) { throw "$served does not match the sha512 in latest.yml" }
    Write-Host "sha512 OK"
  }

  $latest = Invoke-RestMethod -Uri "$base/releases/latest?platform=win" -TimeoutSec 5
  Write-Host "releases/latest: available=$($latest.available) feedReady=$($latest.feedReady)"
} finally {
  if ($fake) {
    Remove-Item -Force $ymlPath, $exePath -ErrorAction SilentlyContinue
  }
}

Write-Host ""
Write-Host "SMOKE PASS — update feed is serving correctly at $base/updates/desktop"
