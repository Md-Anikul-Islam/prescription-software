# Contributor setup (hassle-free)

**Audience:** New collaborators (e.g. invited GitHub users) on Windows.  
**Goal:** Clone → database → API → Doctor + Assistant running in under an hour.

Companion: [`CONTRIBUTING.md`](../CONTRIBUTING.md) · [`LOCAL_SETUP.md`](./LOCAL_SETUP.md) · [`DEVELOPER.md`](./DEVELOPER.md)

---

## 0. What you get access to

| You can | You cannot |
|---|---|
| Clone the repo, create **feature branches**, push those branches, open **PRs** | Push or merge to **`main`** (owner approval required) |
| Run the full stack locally | Change production / live clinic servers (unless separately granted) |

Accept the GitHub invite email first: **Collaborator → Write** on `Zis-an/prescription-software`.

---

## 1. Install once (machine prerequisites)

| Tool | Version | Notes |
|---|---|---|
| **Git** | latest | https://git-scm.com/download/win |
| **Node.js** | **20+ LTS** | https://nodejs.org/ — include npm |
| **PostgreSQL** | 14+ (17 OK) | https://www.postgresql.org/download/windows/ — port **5432**, remember the `postgres` password, install **Command Line Tools** |

Add Postgres `bin` to PATH if `psql --version` fails, e.g.:

`C:\Program Files\PostgreSQL\17\bin`

Verify:

```powershell
git --version
node -v          # v20.x or newer
npm -v
psql --version
```

Optional later (not required for first Doctor/Assistant run): Ollama / Whisper runtime — see `docs/DEVELOPER.md` “Local AI”.

---

## 2. Clone

```powershell
git clone https://github.com/Zis-an/prescription-software.git
cd prescription-software
git checkout main
git pull
```

---

## 3. One-shot bootstrap (recommended)

From **repo root**:

```powershell
powershell -File scripts/bootstrap-dev.ps1 -SetupDb
```

What it does:

1. Checks Node 20+
2. Copies `.env.example` → `.env` (if missing)
3. Creates Postgres user/db `clinicalos` / `clinicalos_dev` (prompts for `postgres` password)
4. `npm install` in `apps/api`, `web-doctor`, `web-assistant`, `desktop`
5. `prisma migrate deploy` + seed (default **3000** medicines for a faster first seed)

Re-run without re-seeding:

```powershell
powershell -File scripts/bootstrap-dev.ps1 -SkipSeed
```

Full DGDA medicine pack (slow):

```powershell
powershell -File scripts/bootstrap-dev.ps1 -SetupDb -SeedLimit 0
```

Manual DB-only path: [`LOCAL_SETUP.md`](./LOCAL_SETUP.md).

---

## 4. Run Doctor + Assistant (browser)

**Terminal A — API**

```powershell
cd apps\api
npm run start:dev
```

Wait until you see it listening on port **3001**. Health: http://127.0.0.1:3001/health

**Terminal B — Doctor**

```powershell
cd apps\web-doctor
npm run dev
```

→ http://127.0.0.1:5177/

**Terminal C — Assistant**

```powershell
cd apps\web-assistant
npm run dev
```

→ http://127.0.0.1:5174/

### Seeded logins

| Role | Login | Password |
|---|---|---|
| Doctor | `ayesha.rahman@clinicalos.demo` | `Doctor123!` (or OTP `123456`) |
| Assistant | `assistant@clinicalos.local` | `Assistant123!` |
| Super Admin | `superadmin@clinicalos.local` | `SuperAdmin123!` |

More roles: root [`README.md`](../README.md).

---

## 5. Optional: Desktop (Electron)

API must already be running.

```powershell
cd apps\desktop
npm run build --prefix ../web-doctor
npm run build --prefix ../web-assistant
npm run build:main

# Quit any old Clinical OS / Electron windows first
Remove-Item Env:\CLINICAL_OS_OPEN_ALL -ErrorAction SilentlyContinue
$env:CLINICAL_OS_ENTRY = "doctor"
$env:CLINICAL_OS_OPEN_PANELS = "assistant"
npm run start
```

After small Doctor UI edits: rebuild `web-doctor`, quit Electron, then `npm run start` again with the same env vars.

---

## 6. Git rules (required)

```powershell
git checkout main
git pull
git checkout -b feat/my-change
# ... edit, commit ...
git push -u origin HEAD
```

Then open a **Pull Request → `main`** on GitHub. The owner merges after review.

Do **not**:

- Commit on `main`
- Force-push
- Merge your own PR into `main`

---

## 7. Common problems

| Symptom | Fix |
|---|---|
| `psql` not found | Add PostgreSQL `bin` to PATH; reopen PowerShell |
| `prisma migrate` / DB connection error | Confirm Postgres service running; `.env` `DATABASE_URL` matches setup script; re-run `-SetupDb` |
| API starts but panels blank / CORS | Use `127.0.0.1` URLs; ensure `CORS_ORIGINS` in `.env` includes `:5174` and `:5177` |
| Port in use | Stop the other Node process or change `API_PORT` |
| Electron shows old UI | Fully quit Clinical OS / Electron, rebuild panels, start again |
| Seed takes forever | Bootstrap defaults to `SeedLimit 3000`; avoid `0` until you need the full pack |

---

## 8. Docs map

| Doc | When |
|---|---|
| [`CONTRIBUTING.md`](../CONTRIBUTING.md) | Short rules + bootstrap pointer |
| [`LOCAL_SETUP.md`](./LOCAL_SETUP.md) | Postgres details |
| [`DEVELOPER.md`](./DEVELOPER.md) | Architecture, modules, IPC, local AI |
| [`USAGE_GUIDE.md`](./USAGE_GUIDE.md) | How each role uses the product |
| [`ENTRY_POINTS.md`](./ENTRY_POINTS.md) | Ports and visit flow |
| [`BRANCHING.md`](./BRANCHING.md) | Branch naming / demos |
