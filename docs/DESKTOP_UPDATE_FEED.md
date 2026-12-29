# Desktop update feed (electron-updater)

Doctor desktop apps auto-update from a **generic HTTP feed hosted by the Clinical OS API**.

Feed URL (default): `{CLINICAL_OS_API_URL}/updates/desktop`

## What is implemented

- Packaged `apps/desktop` checks the feed shortly after launch, **every hour** while open (override `CLINICAL_OS_UPDATE_INTERVAL_MS`), on wake from sleep, and via Help → **Check for updates…**
- Updates download in the background. **No blocking dialog** — a toast offers optional restart; otherwise the update installs automatically on quit (`autoInstallOnAppQuit`).
- Feed resolution order:
  1. `CLINICAL_OS_UPDATE_URL` (optional CDN override)
  2. `{CLINICAL_OS_API_URL}/updates/desktop`
  3. `http://127.0.0.1:3001/updates/desktop` (the app always sets the feed itself, so `build.publish.url` in `apps/desktop/package.json` is not read)
- API serves files from `apps/api/uploads/desktop-updates/` at **`GET /updates/desktop/*`**
- Super Admin can upload installer + `latest.yml` in Admin → **Releases** (`POST /releases/publish-feed`)
- CLI: `scripts/publish-desktop-update.ps1` builds, copies artifacts, optionally registers the store release
- `GET /releases/feed-status` — ops health for the feed

## Publish a release (every desktop change)

```powershell
# Bump + build + copy into API uploads (register store row if you pass -Token)
powershell -File scripts/publish-desktop-update.ps1 -Version 0.1.1

# Optional: register DesktopRelease for the public store CTA
powershell -File scripts/publish-desktop-update.ps1 -SkipBuild -Token $env:COS_ADMIN_TOKEN
```

Or in Super Admin → Releases → **Upload & publish feed** (attach `ClinicalOS-Setup-*.exe` + `latest.yml` from `apps/desktop/release/`).

Artifacts required on the feed:

- `latest.yml`
- the `.exe` named inside `latest.yml`
- `.blockmap` if present (differential updates)

## Production

1. Set `PUBLIC_API_URL` to the HTTPS API doctors reach (used when writing download URLs).
2. Ensure API process can write `uploads/desktop-updates` (or set `DESKTOP_UPDATE_DIR`).
3. Docker Compose already mounts `./apps/api/uploads` into the API container.
4. Set `CLINICAL_OS_API_URL` on each clinic PC to that API (the installer has no built-in server address). Later updates pull automatically when online and apply on quit (or toast click / Help → Check for updates).

## Verify

```powershell
# API must be running on :3001
powershell -File scripts/smoke-desktop-update-feed.ps1
```

## Limits

- Dev / unpackaged Electron does **not** auto-update (unless `CLINICAL_OS_UPDATE_FORCE=1`).
- Code edits alone do nothing for clinic PCs until you publish a new version to the feed.
- Update applies after download + restart (not a live mid-session code patch).
- Electron main resolves the feed to Nest directly (not the Vite `/api` proxy).
