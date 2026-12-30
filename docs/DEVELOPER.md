# Clinical OS (BD) — Developer Handbook

**Audience:** Engineers working in this repository  
**Product:** Unified Clinical Practice Platform for Bangladesh  
**Tagline:** One Doctor. One Patient Record. Every Chamber.  
**Status:** Phase 1 skeleton in progress — doctor JWT shares Postgres with admin/assistant  
**Last reviewed:** 2026-12-30  

> **Keep this document current.** After any meaningful change (new module, DB wiring, IPC, schema, dependency, or runtime path), update the narrative sections below **and** run `python scripts/sync-developer-doc.py`. Cursor agents are instructed to do this automatically via `.cursor/rules/update-developer-doc.mdc`.

Related docs:

| Doc | Purpose |
|---|---|
| [`DEVELOPMENT_PLAN.md`](../DEVELOPMENT_PLAN.md) | Product SDP — pillars, roadmap, proposed stack |
| [`PHASE1_ONE_MONTH_DELIVERY_PLAN.md`](./PHASE1_ONE_MONTH_DELIVERY_PLAN.md) / [`.pdf`](./PHASE1_ONE_MONTH_DELIVERY_PLAN.pdf) | Official one-month Phase 1 skeleton plan (sponsor / non-tech) |
| [`DEMO_CLINIC_DAY.md`](./DEMO_CLINIC_DAY.md) | Week 4 acceptance walkthrough + checklist |
| [`LOCAL_SETUP.md`](./LOCAL_SETUP.md) | Native PostgreSQL setup (Docker not required) |
| [`BRANCHING.md`](./BRANCHING.md) | Git branches, panel slices, `demo/*` tags |
| [`bn/README.md`](./bn/README.md) | বাংলা handbook set (মিশ্র বাংলা–ইংরেজি) |
| [`SCALE.md`](./SCALE.md) | Load-balance readiness (optional Compose) |
| [`REDIS_PLAN.md`](./REDIS_PLAN.md) | Redis, live updates and sessions: status, handoff and go-live list |
| [`PRODUCTION_TODO.md`](./PRODUCTION_TODO.md) | Production deployment tasks and deployment history; update whenever a change needs a production action |
| [`bn/DEPLOYMENT_SCALING_PLAN.pdf`](./bn/DEPLOYMENT_SCALING_PLAN.pdf) | Bengali starter deployment plan for 100 doctors / 2,000 patients (rebuild: `python scripts/build_deployment_plan_pdf.py`) |
| [`WORKFLOW.md`](./WORKFLOW.md) | Clinical / operational workflows |
| [`ENTRY_POINTS.md`](./ENTRY_POINTS.md) | Mermaid diagrams — roles, apps, visit flow |
| [`posters/clinical-os-data-flow-map.png`](./posters/clinical-os-data-flow-map.png) | A2 landscape wiring map (SEND/BACK in cards · API · stores · traces) |
| [`USAGE_GUIDE.md`](./USAGE_GUIDE.md) | How each user type uses the product |
| [`SALES_BATTLE_CARD.md`](./SALES_BATTLE_CARD.md) | Client talk track vs DoctorKoi + gap backlog |
| [`apps/api/README.md`](../apps/api/README.md) | API + seed accounts |
| [`apps/desktop/README.md`](../apps/desktop/README.md) | Desktop app quick start |
| [`templates/README.md`](../templates/README.md) | Print/PDF pad kit |
| [`app-templates/README.md`](../app-templates/README.md) | UI kits & stubs map |

---

## 1. What this project is

Clinical OS is an **offline-first clinical practice platform** aimed at Bangladeshi private chambers: fast prescribing, multi-chamber patient history, DGDA drug search, CDSS alerts, RBAC for assistants, and print/digital Rx share.

This repository is a **logical multi-folder monorepo** (not a root npm workspace). **PostgreSQL** (native local install by default) is the primary shared database. The **NestJS API** (`apps/api`) provides JWT RBAC for clinic roles and company staff roles, and Super Admin–controlled medicine search ranking (including per-doctor **pharma bind**). Role-specific Vite panels live under `apps/web-*`, including a **React/Vite doctor shell** (`apps/web-doctor`). **Default doctor home** after login is the v4 **Rx editor** (`/#/rx-editor`) with groups/templates, offline catalogue, print profiles, and safety checks; the older **Classic workbench** remains at `/#/workbench` (Mic, DGDA search, pharma-bind ranking intact). Electron defaults to the React doctor (`apps/web-doctor`); set `CLINICAL_OS_DOCTOR_UI=html` for the legacy prototype. IPC bridge unchanged. JWT login loads queue/patients and signs via `POST /prescriptions/sign` (also accepts RxContentV2 `content`). Local demo fallback remains on the HTML login page. Docker Compose is **optional**. Plan/docs: `docs/prescription-editor/`.

---

## 2. How the project was created (bootstrap story)

1. **Product plan** authored in `DEVELOPMENT_PLAN.md` (SDP from E-Rx/BD-STRAT/2026/01).
2. **Print/PDF kit** built under `templates/` — field catalog, JSON Schema, EN/BN locales, A4/A5 pad HTML, vanilla `PadRender`.
3. **Doctor UI** under `app-templates/frontend/clinical-os-doctor` (live prototype + DGDA pack). Unused vendor UI kits were removed to keep the repo lean.
4. **Doctor prototype** wired with `demo-db.js` (localStorage EHR) + DGDA formulary import (`scripts/import-dgda-medicines.py` → `data/dgda-drugs.js`, ~49,826 products).
5. **Electron shell** implemented in `apps/desktop` (TypeScript main/preload) that loads the doctor UI, exposes IPC, creates offline data directories, and packages Windows NSIS installers.
6. **Docs** added under `docs/` (workflow, usage, Bengali PDFs via `scripts/md_to_pdf_bn.py`).
7. **API foundation** — NestJS + Prisma + PostgreSQL, multi-role panels, Super Admin medicine ranking, k6 load harness; optional Compose/Redis/Nginx retained for later.

There is **no root `package.json`**. Each subproject installs independently. Desktop UI packaging remains **filesystem + Electron `extraResources`**. Panels talk to the API over HTTP/JWT.

---

## 3. Repository layout

```
prescription/
├── DEVELOPMENT_PLAN.md          # Product & engineering SDP
├── docker-compose.yml           # Optional later stack (not required)
├── docker-compose.scale.yml     # Optional scale profile
├── apps/
│   ├── api/                     # ★ NestJS + Prisma API
│   ├── desktop/                 # Electron doctor shell
│   ├── web-admin/               # SUPER_ADMIN / ADMIN / company staff (+ Plans / Subscriptions / Releases)
│   ├── web-assistant/           # ASSISTANT panel
│   ├── web-patient/             # PATIENT share view
│   ├── web-pharmacy/            # PHARMACIST verify
│   └── web-store/               # Public download + clinic register / join (:5180)
├── app-templates/               # UI kits + Clinical OS HTML stubs
├── templates/                   # Rx print/PDF + form JSON contracts
├── loadtest/                    # k6 harness
├── infra/                       # Postgres init + Nginx configs
├── docs/                        # Product + this developer handbook
├── scripts/                     # Data/docs tooling + doc sync
└── .vscode/                     # Launch/tasks
```

**Naming rule of thumb**

| Folder | Meaning |
|---|---|
| `apps/` | Product code you run and ship |
| `app-templates/` | Doctor HTML prototype (`clinical-os-doctor`) |
| `templates/` | Prescription **print/PDF** contracts (not app chrome) |

### 3.1 Git branches and demo slices

Remote: `https://github.com/Zis-an/prescription-software.git`

| Branch | Purpose |
|---|---|
| `main` | Full monorepo — default clone and complete product demo |
| `stage` | Pre-production / UAT (promote from `main`) |
| `production` | Release line (promote from `stage` / `main`; tag `vX.Y.Z`) |
| `panel/admin` · `panel/assistant` · `panel/patient` · `panel/pharmacy` · `panel/doctor` | Thin runnable role slices (shared API platform + one surface) |

Annotated tags on `main` history for micro client demos: `demo/scaffold`, `demo/api-auth`, `demo/form-save`, `demo/pharmacy`, `demo/doctor`, `demo/full`.

Full workflow: [`docs/BRANCHING.md`](./BRANCHING.md).

---

## 4. Technologies in use

### 4.1 Implemented today

| Layer | Technology | Evidence |
|---|---|---|
| API | NestJS 10 + Prisma 6 + PostgreSQL 16 | `apps/api/` |
| Auth / RBAC | JWT + Passport; roles enum | `apps/api/src/auth/` |
| Admin / role panels | Vite vanilla JS | `apps/web-admin` … `web-pharmacy` |
| Doctor UI (React port) | React 19 + Vite 6 + React Router (HashRouter) | `apps/web-doctor/` |
| Desktop runtime | Electron `^33.2.1` (doctor + role panels in separate windows) | `apps/desktop/package.json` |
| Main/preload language | TypeScript `^5.7.2` → CommonJS `dist/` | `apps/desktop/tsconfig.json` |
| Packaging | electron-builder `^25.1.8` (Windows NSIS) | `apps/desktop/package.json` `build` |
| Doctor UI (HTML prototype) | Vanilla HTML5 / CSS / IIFE JS (default Electron load) | `app-templates/frontend/clinical-os-doctor/` |
| Demo persistence (doctor) | `localStorage` (`clinicalos.demo.v1`) | `demo-db.js` |
| Shared clinical DB | PostgreSQL (native local; optional Compose) | `.env` `DATABASE_URL` · [`LOCAL_SETUP.md`](./LOCAL_SETUP.md) |
| Drug KB (API) | `medicines` table + ranking | Prisma `Medicine` |
| 3D anatomy catalog | `anatomy_meshes` + `anatomy_structures` (BodyParts3D CC BY 4.0) | Prisma + `public/anatomy/bp3d/` |
| Drug KB (offline pack) | In-memory columnar JS (~50k rows) | `data/dgda-drugs.js` |
| Live updates, login codes, limits, cache, jobs | Redis with `ioredis` and `bullmq` (optional in development, required in production) | `REDIS_URL`; `apps/api/src/redis`, `apps/api/src/realtime` |
| LB | Nginx least_conn (optional scale profile) | `infra/nginx/` |
| Load tests | k6 | `loadtest/` |
| Print kit | JSON Schema + vanilla `PadRender` | `templates/` |
| Node requirement | `>=20` | api + desktop `engines` |

### 4.2 Doctor helper & library

- **Library** (`LibraryItem`): Super Admin / Admin publish guidelines, anatomy kits, **case studies**, journals, and how-tos (`LibraryKind` includes `CASE_STUDY`). Optional JSON `meta` stores author/source/DOI, magazine **`heroImage` / `figures` / `keyPoints` / `readingMinutes`**, optional PDF preview/download URLs, and anatomy `modelKit` ids. Bodies support markdown-ish headings, lists, callouts (`>`), and `![caption](url)` figures. CRUD: `GET/POST/PATCH/DELETE /library`. Doctors browse under **Library** in `apps/web-doctor` with an in-app **photo magazine reader** (PDF is optional, not the primary format).
- **3D Anatomy studio** (doctor Library): BodyParts3D 4.0 open atlas (CC BY 4.0) — 2,234 element GLBs + 4,273 named ISA/PART-OF structures under `apps/web-doctor/public/anatomy/bp3d/`. Studio kits cover heart, coronary, lungs, abdomen, brain, whole-body overview, and system kits (cardiovascular, respiratory, digestive, nervous, musculoskeletal, urinary, endocrine, genital, integumentary) plus an **atlas search** that loads any named structure. Postgres tables `anatomy_meshes` / `anatomy_structures` are seeded from `catalog.json`; API `GET /anatomy/summary|structures`. Rebuild meshes with `python scripts/import-bodyparts3d.py`. Attribution required: “BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International”. Primitive R3F kits remain as offline fallback if the catalog is missing. Explode, layer toggles, isolate, clip, x-ray/wireframe, lighting, fullscreen, snapshot.
- **UI control system** (doctor + admin): shared clinical tokens (`--control-h` 34px, `--radius` 6/`4`) — segmented nav/tabs/support/workbench shortcuts, equal-height Chat/Contacts, restrained chrome (no mismatched pills).
- **Typography (EN + BN):** project-wide **Noto Sans** (English/Latin) + **Noto Sans Bengali**, with **Noto Sans Mono** for codes — Google/Unicode Noto family loaded via Google Fonts on all `apps/web-*` panels, doctor HTML prototype, and Rx pad CSS (Nikosh/Kalpurush remain print fallbacks).
- **Rx line controls:** dose Mic sits **inline** with the dose input (not stacked); dose / frequency / days / Remove share one control rhythm so the medicine row stays level (grid columns `minmax(0, …)` so the frequency field cannot overlap days). **Frequency / duration / Instr chips use plain words** (not OD/BID/TID). Prescription **Language** (`en` | `bn`) drives **workbench UI labels** (nav, sections, buttons — `lib/i18n.tsx`, persisted `cos.doctor.locale`), dose chips, the frequency dropdown, signed line text (`instructions` + `instructionsBn`), and pad print — English **or** Bengali, not both stacked on chips. **One Advice box** is lifestyle-only (rest/diet/walk); medicine how-to lives on each Rx **Instr.** chip. Dose text is **form-canonical** (`1 tab` / `5 ml` / `1 amp`…) via `canonicalizeDose` / `defaultDoseForForm` so bare `1` vs `1 tab` drift cannot happen. Old abbreviations still normalize when loading saved lines (`apps/web-doctor/src/lib/frequency.ts`).
- **Super Admin micro-controls** (`org_settings` key `org.controls.v1`): Admin **Super controls** page (`GET/PUT /org/controls`, public `GET /org/public`). The page fills the remaining width like Pharma bind, with a compact 2-column admin UI, **EN / বাংলা** language switch (`cos.admin.lang`), and an i button on each section that opens the how-to text. Brand CSS colors push into doctor `--brand` / `--brand-soft` / `--brand-2`. **Pharma product spotlight + search bind** (optional, independent): Admin **Pharma bind** uses catalog **facet comboboxes** (`GET /medicines/facets?field=brand|generic|company`) — brand/generic/company must be picked from DGDA catalog, not free-typed. **`pharmaBindRules[]`** holds many product pins (one doctor can be on Amodis + Seclo + more); search uses `pharmaBindsForDoctor`. Flat `pharmaBind*` fields stay synced to rule `[0]` for older clients. **Spotlights** (`spotlights[]`, each with its own image/eyebrow/title/caption/link/doctors) are managed **only on the Pharma bind page** — Super controls has no spotlight section, and `PUT /org/controls` keeps the stored list. Only doctors assigned to a spotlight see one. It is a separate screen ad on doctor workbench, login, and the Rx editor; login and Rx editor use a light official sponsored placement with a Sponsored disclosure (a compact strip below the pad on the Rx editor), and the ad is never printed. Legacy `sponsorCompany` migrates into `pharmaBindCompany`. `GET /org/public` accepts optional Bearer JWT and returns a filtered `sponsor` payload for that doctor. **Maintenance mode** + banner message on doctor/assistant. Feature kill-switches (`apps/api/src/org/feature-locks.ts`): Helper (+ diagnose), Library, Mic, 3D Anatomy, medicine search, Rx sign, pad print, patient share, WhatsApp, patient registration, queue intake, sync push, appointments, print profiles, assistants, chambers, templates/groups/My items, eye glass, dental chart, diet chart, physiotherapy, queue display, visit fees, assistant presence, and day close. Missing flags stay on. Clinic ops holds the eight front-desk switches (registration, queue, sync push, appointments, queue display, visit fees, assistant presence, day close); Doctor features lists every lock and mirrors those eight. `featureScopeLocks` can turn a feature off for one clinic or one doctor while the clinic-wide switch stays on. Effective flags are the org switch AND the clinic plan AND those scope locks. **Max Rx lines** is enforced on sign, online and offline, and the **search blocklist** hides chosen generics, brands and companies everywhere a medicine can be added (details under Super controls below). Per-medicine **Lock** (`medicines.isActive=false`) hides that drug from every search; per-user **Lock account** (`users.isActive=false`) blocks JWT/OTP login.
- **Clinic store & plan-gated subscriptions** (SSLCommerz sandbox + offline fallback): Prisma `Clinic`, `SubscriptionPlan`, `Subscription`, `BillingPayment`, `BillingInvoice`, `DesktopRelease`, `User.clinicId`. Public `apps/web-store` (:5180) — Windows download CTA (`GET /releases/latest`; falls back to the installer on the update feed when the registered file is missing), plan catalog (`GET /billing/plans`), `POST /auth/register-clinic` (a doctor owner is placed on the plan they chose; if they choose none, the clinic starts on the **Free** tour plan, **ACTIVE**. The first chamber is named **Default chamber**. A paid plan is **PENDING**, or **ACTIVE** when the plan has `trialDays`, + one-time checkout token. A clinic-admin owner still picks a plan), `POST /billing/checkout/guest`, `POST /auth/register-staff` (invite code; requires **ACTIVE** sub). A plan does not limit how many doctors or assistants a clinic can add. The seeded Green Life demo clinic (`DEMOCLIN`) is on **Clinic Plus** so a doctor can still be added from the store. Checkout posts to SSLCommerz (`sandbox.sslcommerz.com` by default; store `testbox` / `qwerty` unless `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWD` are set). Success, fail, cancel, and IPN land on `/billing/sslcommerz/*` for both POST and GET; the API re-validates `val_id`, amount, currency, and `tran_id` before activating the clinic and issuing an invoice. A gateway `risk_level` of 1 holds the payment as REVIEW until Super Admin approves it. A catalog `trialDays` value starts an ACTIVE trial at registration; staff can join during the trial, and the clinic becomes PAST_DUE if the trial ends unpaid. `PUBLIC_API_URL`, `PUBLIC_STORE_URL`, and `PUBLIC_DOCTOR_URL` must be reachable by the paying browser. Local IPN cannot arrive from SSLCommerz to localhost; the browser success callback still validates server-side. Super Admin: Plans / Subscriptions / Releases in `web-admin` — catalog copy, feature matrix, payment ledger. Plans differ by features, not by doctor or assistant count. Plans use compact cards. Subscriptions uses dense tables with search and filters for status, plan, and payment. Create/edit plan forms, clinic details, and payment review open in modals. The edit-plan modal has a Store listing checkbox with a caption that says the plan is shown in the store and on the clinic plan page. Seed adds named demo clinics such as Padma Care Chamber and Surma Diagnostic Centre, with active, pending, past-due, and cancelled subscriptions. A validated SSLCommerz payment activates the clinic automatically; the subscriptions page shows waiting, paid, and review states instead of a Mark paid step. Offline cash or bank payment can still be recorded when no gateway checkout is open. Risk-held payments stay REVIEW until Super Admin approves them. Doctor web and desktop: **Clinic plan** (`/#/billing`) shows status, renew/upgrade, invoices, and cancel-at-period-end; Electron opens the hosted checkout in the system browser. JWT allows PENDING / PAST_DUE sign-in; `SubscriptionActiveInterceptor` keeps clinical APIs closed until the plan is ACTIVE (platform `ADMIN` without `clinicId` exempt). Effective features = plan **AND** org.controls.
- **Desktop auto-update feed:** Packaged Electron uses electron-updater against **`GET /updates/desktop`** (files under `apps/api/uploads/desktop-updates/`, override `DESKTOP_UPDATE_DIR`). Quiet checks after boot, hourly (`CLINICAL_OS_UPDATE_INTERVAL_MS`), and on wake; downloads in background; toast can restart silently or update installs on quit (no blocking dialog). Feed URL is `CLINICAL_OS_UPDATE_URL`, else `{CLINICAL_OS_API_URL}/updates/desktop`, else `http://127.0.0.1:3001/updates/desktop`. Publish with `scripts/publish-desktop-update.ps1` or Admin → Releases. See [`DESKTOP_UPDATE_FEED.md`](./DESKTOP_UPDATE_FEED.md).
- **Helper** (`HelperMessage` + ask engine): floating Helper dock — text or voice reply (browser TTS/STT), richer intents (sync/print/OTP/queue/sign/BMDC/`case_study`/`anatomy_3d`/library/`diagnose`), suggestion chips, clickable Library hits (`/library?open=`), step lists, transactional ask writes, and escalation contacts from admin users + `org_settings`. **System diagnose** (`POST /helper/diagnose` + Ask “Diagnose my system”): live DB/migration checks, client error journal (failed GET/POST/sync), and plain-English translation of technical failures for non-tech users. **Desktop:** after API ask/diagnose, Helper polishes wording via local **Ollama/Qwen** (`clinicalOSDesktop.localLlmAsk`); if API is down and Qwen is ready, ask falls back to local LLM. Web browsers never run Ollama. Endpoints: `POST /helper/ask`, `POST /helper/diagnose`, `GET /helper/history`, `DELETE /helper/history`, `GET /helper/contacts`.
- **Doctor UI type size**: one token `--fs-ui` (0.8125rem) for the whole prescription surface — inputs, placeholders, chips, Mic, buttons, and field labels share that size (weight/color may still differ). Print pad templates keep separate typography.
- **Field headset dictation**: assistant desk (`voice-field.js` + `speech-repair.js`) and doctor workbench (`DictationMic` + `voiceDictation.ts` + `localStt.ts`) — focus/press **Mic·EN/Mic·BN** (or **Alt+M**), speak, transcript fills the field. **Shift+click** toggles `en-US`/`bn-BD`. **Assistant (web + desktop): always Chrome/Edge** — web uses in-browser Web Speech; desktop IPC sends `mode=chrome` to the real Chrome/Edge helper (Electron’s own Web Speech returns `network`). **Strict voice routing (desktop + web):** only **medicine search** (`sttMode=drug`, English) uses **Whisper + Ollama**. Every other Mic — complaint, history, O/E, diagnosis, advice, dose, solo intake, assistant desk, Helper — uses **Chrome/Edge** Web Speech (web: in-browser; desktop: IPC `mode=chrome` → real Chrome/Edge helper, because Electron’s own Web Speech returns `network`). Medicine search has no BN toggle. Pressing a Chrome/Edge Mic without internet shows an alert that the device must be connected (`lib/voiceOnline.ts`, same check in `voice-field.js`); the medicine Mic stays local. Investigation, Treatment plan, Follow-up and **Labs Quick have no Mic**. Desktop `dictateOnce` ignores omitted/`clinical`/`name` modes and will not start Whisper unless `mode=drug`. No Chrome binary → Windows SAPI. Only one Mic runs at a time; clicking the active Mic again ends the capture (including the desktop Chrome/Edge helper) and keeps what was heard. Medicine Whisper path: sidecar (`apps/desktop/stt-sidecar` v1.5.0, port `8765`, or `18765` when another program holds 8765; clients probe both) with PortAudio device retry (`CLINICAL_OS_STT_INPUT_DEVICE` / default / non-WDM-KS). Clients send `mode=drug`; the sidecar transcribes with Whisper and `medicine_interpret.py` matches the words by sound against the DGDA formulary (`medicineBrands` / `medicineGenerics` in `data/drug_catalog.json`, from `scripts/export-stt-drug-catalog.mjs`), then Ollama (`qwen3:4b-instruct`) picks the formulary name. The result replaces the search query. `POST /interpret` runs the same step without a mic. If Ollama is down the best formulary match is used and the toast says so. If the sidecar is down the Mic shows an error and does not switch to another engine. Assistant fields accept Bangla digits and spoken phone / BP values. Env: `CLINICAL_OS_STT_URL`, `CLINICAL_OS_STT_MODEL` (default `small`), `CLINICAL_OS_STT_DISABLE=1`, `CLINICAL_OS_STT_AUTOSTART=0`, `CLINICAL_OS_STT_PYTHON`, `CLINICAL_OS_CHROME`. Logs: `%APPDATA%/…/clinical-os/logs/stt-sidecar.log`. BrowserWindow uses `sandbox: false` + `contextIsolation` so preload exposes `window.clinicalOSDesktop`. **BD name pronunciation repairs** plus teachable lexicon (**Save spelling** → `cos.voice.nameFixes.v1`). Allow mic under Windows Privacy for **Chrome/Edge** / **Electron** / **Clinical OS**.
- **Phase 2 clinical assist**: workbench CDSS (`cdss.ts`) covers allergy/class, duplicates, curated DDI, pregnancy/lactation, renal/hepatic — and now **lab-aware** cues from attached `lab_observations` (`labHints.ts` quick picks + H/L/N inference + Flags suggestions). Visit-flow chips near Sign+print (auto WhatsApp / next patient). **No patient phone → WhatsApp and SMS/link forward are skipped** by default (print + share URL on pad still work); opt-in “Still open WhatsApp if patient has no phone” in Shortcuts (?). **Local AI (self-contained desktop):** Store builds must ship `apps/desktop/runtime/` (embeddable Python 3.12 + STT wheels, portable Ollama zip, optional Whisper/Qwen weights) via `extraResources`. Prepare with `powershell -File scripts/prepare-desktop-runtime.ps1` (+ `-WithModels` for `dist:win`). Boot prefers **bundled** `runtime/python` and `runtime/ollama` — no system Python/Ollama required. Whisper cache = `runtime/models/whisper`; Qwen via `OLLAMA_MODELS` = `runtime/models/ollama` (copied to userData if resources are read-only). IPC: `localAiStatus`, `localLlmAsk`. Env overrides: `CLINICAL_OS_LLM_DISABLE=1`, `CLINICAL_OS_STT_DISABLE=1`, `CLINICAL_OS_STT_PYTHON`, `CLINICAL_OS_OLLAMA`. **CDSS** stays rules/data. **Web (same PC):** only medicine-search Mic uses the local Whisper sidecar, which asks Ollama on `:11434` to interpret the medicine name; every other Mic uses browser Chrome/Edge speech. Helper dock in Electron uses IPC `mode=chrome` (never Whisper, never Electron Web Speech). Panel shells resolve API via runtime `apiBase()` / inject (`CLINICAL_OS_API_URL`) so `file://` desktop loads pick up Nest after paint. Remote browsers cannot use PC-local Whisper without a later audio-upload path. Branch: `feat/local-ai-agent` until accepted.

- **Specialty + calculators**: doctor workbench **Clinical tools** dock (`ClinicalToolsDock`) — 16 specialty exam sheets (`specialtyModules.ts`) and body/cardio/renal/neuro/obs/rheum/oncology calculators (`clinicalCalculators.ts`) that apply into complaint / O/E / diagnosis / investigations / advice. Specialty sheet uses a roomy vertical stack (`.ct-sheet` ~28px gaps between fields, diagnosis chips, investigations, and Apply). Quick investigation chips + expanded specialty visit presets. Client talk track: [`SALES_BATTLE_CARD.md`](./SALES_BATTLE_CARD.md).
- **Dose schedule strip**: each Rx line has a DoctorKoi-style single-line dose chip strip (`DoseScheduleStrip` / `doseSchedule.ts`) — 0…6 with fractions, custom input, and nested “…” more amounts; BN digits when Prescription Language is বাংলা.
- **Assistant EN/BN**: `apps/web-assistant` header Language toggle (labels + tips), Mic·EN/BN via Shift+click — **always Chrome/Edge Web Speech** (web: in-browser; desktop: IPC `dictateOnce` with `mode=chrome` → Chrome/Edge helper). No Whisper on the assistant desk. Section “i” tips (`section-tip.js`). Desktop assistant panel loads the same Vite UI.
- **Doctor EN/BN**: `apps/web-doctor` (web + Electron) Language control is in the **app header** (EN / বাংলা) on every authenticated page, plus login and the classic workbench pad Language control. UI chrome uses `LocaleProvider` + `useT`. Mic speech language remains Shift+click on each Mic·EN/BN.
- **Nav (Rx editor home):** **Patients** is back in the doctor header (`/#/patients` list from `GET /patients/mine`, `/patients/:id` chart from `GET /patients/:id/chart`). **Queue** stays in the Rx editor Patient drawer (today’s serial, search, new patient, follow-ups due). `/queue` is the **Queue** page (below). **Classic workbench** and **Page Setting** are hidden from nav; `/workbench` → `/rx-editor`, `/page-setting` → `/print-profiles`. Print customization is **Print profiles** only (chamber-scoped). Signature prints as a body section. Clinical Mic is on CC / History / O/E / Diagnosis / Advice AddBoxes (+ medicine search Mic).
- **Post-merge Rx / catalogue fixes:** medicine typeahead no longer treats short mid-string hits (`ace` in Paracetamol / Pharmaceuticals) as matches; catalogue `rev` BigInt is stripped from JSON; Repeat keeps follow-up day counts and phrases; chart Repeat does not lose to an older draft; doctor Assistants lists staff on the doctor’s chambers; admin medicine search ranks exact/prefix brands first. Online and offline medicine search use the same order (see Medicine search order).
- **Item rows in the Rx editor** (`editor/sections/shared/ItemRows.tsx`): every added item (complaint, history, examination, investigation, diagnosis, plan, advice) is one row filled in directly: name, the section's own boxes, note, move and remove. A section passes `row(index)`. Boxes: `PickInput` (click to choose or type to find), `DurationInput` (type `3`, `3w` or `৩ সপ্তাহ`; rules in `durations.ts`), `DateCell`, `NoteInput compact`. Lists open in the browser's top layer (`FloatList`), so the panel does not cut them off. Side is on every complaint; in investigation and diagnosis it shows only for orthopaedic and ENT doctors, or when an item already has one.
- **Specialty forms in the Rx editor** (`apps/web-doctor/src/editor/sections/specialties/`): picked from the doctor's free-text specialty (`doctorSpecialty.ts`). Dental, ENT, orthopaedic and gynae stay as before. Also: breast, eye, oncology, cardiology, diabetes, endocrine, paediatrics, rheumatology, vascular and surgery. Forms sit in On examination, Treatment plan and Diagnosis as a tab (Alt+E), and in History as a chip. Values live in `content.specialty[form.id]`. Groups never keep these forms (`PATIENT_FORMS` in `apps/api/src/doctor-groups/group-input.ts`). The API accepts up to 180 fields per form, so deploy the API and the doctor app together. Oncology treatment prints under its own heading above Advice. A serious alert on one treatment medicine blocks save until a reason is given. For a patient under 12 the medicine ☰ menu has Child dose (mg/kg); a child's mL or mg dose is not remembered as the usual dose. Dose sums and option lists still need a clinical review before real use.
- **Queue management** (`apps/api/src/queue`, `apps/web-doctor/src/queue`): `/queue` shows Now seeing, then **Today's list**: waiting serials in calling order followed by today's confirmed appointments with no serial yet (`booked` in `GET /queue/board`, by time). Rows drag (`@dnd-kit`, also by keyboard) into a draft order that **Save order** stores (`POST /queue/order` with `items` of `q:<queue id>` / `a:<appointment id>`: booked patients get serials in list order, waiting rows left out keep their turn after the rest); **Give serial** adds one booked patient to the end. Done / Not here sit below, with Call next, Call again, Not here, Done, **Announcement**, **Live preview** (opens the real screen, `#/screen/<key>`, in a new tab; also on Setup, `openLiveScreen` in `queue/api.ts`) and **Setup**; it books nothing (booking lives on Appointments). Setup configs from an older API are filled with defaults on the client (`withDefaults` in `queue/api.ts`). **Announcement** (`AnnounceDialog.tsx`) shows a ready or own message on the waiting-room screen, reads it aloud once, and pauses visits for 5–30 min or until resumed (`queue_pauses`, `POST /queue/pause`, `POST /queue/resume`): `POST /queue/call` answers 409 and auto-call waits while paused. **Setup** (`/queue/setup`) designs the screen: layout (`doctor-left` default, `doctor-right`, `slides`, `queue`), colours (presets in `queue/themes.ts` or custom; default is the clinic green), doctor card (from the profile until edited), software name top left, sponsor logo and text top right, a large clock in the middle, with a live preview. The screen has no buttons; a press anywhere starts full screen and sound. Setups saved with slides before layouts existed open as `slides`. `queue_items.position` is the order (ties by serial; new rows join at the end), `visit_type` (`new` | `followup` | `report`) is null until staff choose it (then worked out from past prescriptions); a patient booked for today joins with the appointment's type and fee. `fee_bdt` is set on joining from the chamber's fee for the type (`feeFor` in `queue-rules.ts`) and follows a change of type unless staff set their own amount or it is paid, `called_at` / `call_count` drive the voice. Any change that brings a patient into the room counts as a call: `POST /queue/call`, and also `PATCH /queue/:id` to `current` (opening a waiting patient in the Rx editor, the assistant's **Current**), so the screen and voice announce it. Offline `queue.upsert` replays through sync do not count as calls, since they arrive late. `GET /queue/board` and `GET /queue-screen/:key` return `serverTime` (and the screen's `now.calledAt`); screens and the doctor's computer read a call aloud only while it is under 45 s old on the server's clock, so a screen that reconnects after a long break shows the current patient without announcing them again. Endpoints: `GET /queue/board`, `POST /queue/order`, `POST /queue/call` (`currentId` is who the caller sees, 409 when out of date), `POST /queue/:id/move`, `GET/PUT /queue/setup`, `POST /queue/setup/new-link`. Doctor and assistant roles may use all of them; the assistant panel has no screen for them yet. The header's queue menu works on every page, and `queue/store.ts` polls every 4 s and reads calls aloud.
- **Appointments** (`apps/web-doctor/src/appointments`, `/#/appointments`): a date range (starts on today; Today / Tomorrow / Next 7 days / This month, or From–To, at most 92 days) listing follow-ups from prescriptions and visits booked directly, grouped by day, filtered by status; book, change, change status, **Write Rx** (brings today's patient into the room, then opens the editor with them). Statuses (`apps/api/src/appointments/status.ts`): `confirmed` on booking → `room_in` while the patient is the queue's current patient ("Now seeing": set by Room in, Write Rx, opening a waiting patient in the Rx editor, or a call; sent back to waiting or Not here returns it to `confirmed`, Done makes it `completed`) → `completed` when a prescription is signed (`followup` when that prescription books the next visit); `no_show` is shown for a confirmed visit whose day has passed; `cancelled`. Staff can set any status by hand. `discount_bdt` comes off `fee_bdt`; the queue charges the payable amount. `POST /appointments`, `PATCH /appointments/:id` (doctor, or staff of the chamber); `GET /appointments` returns open visits (confirmed, room_in); `all=1` returns every status, `status=` filters. Direct bookings have `from_day` null: a prescription closes them only on or after their own day. One open (`confirmed` or `room_in`) direct visit per doctor, patient and day, enforced by the partial unique index `appointments_direct_open_day_key`. A concurrent book or reschedule that hits that unique day returns 409. Optional `time` (`HH:MM`), `visit_type` (`new` | `followup` | `report`), `fee_bdt` (left out = the chamber's fee for the type), `note`. Booking needs the patient's name, mobile number and age (400 otherwise); the dialog asks for missing ones and saves them on the patient. Chambers keep one fee per visit type: `fee_bdt` (new), `fee_followup_bdt`, `fee_report_bdt` (empty = same as new).
- **Waiting-room screen** (`/#/screen/:key`, no login): `GET /queue-screen/:key` returns only serials and names as the setup allows. Setup per chamber (`queue_setups`, page `/queue/setup`): slides (image, title, description; images inline, 12 at most), language, names, notice, voice texts. Voice uses the browser's own voices; Bangla needs a Bangla voice on that device, otherwise English is read. The patient's name is spoken as its own, slower phrase. **LAN test:** `node scripts/queue-test-day.mjs --web http://<LAN-IP>:5180` fills today's Green Life queue with 15 patients (Bangla names), turns the TV voice on, and prints the doctor and TV links; serve the panel with `npx vite --host 0.0.0.0 --port 5180` in `apps/web-doctor` (the `/api` proxy reaches the API on the host). On plain-http network addresses the setup page's **Copy link** and offline Rx codes fall back from `navigator.clipboard` / `crypto.randomUUID`.
- **Patient and assistant scope:** `GET /patients`, `GET/PATCH /patients/:id`, and doctor sign require a visible patient (doctor: own, clinic, or chamber queue; assistant: chamber patients). A doctor can hide a patient with `DELETE /patients/:id`. The row stays, with `deletedAt` set, and the patient's prescriptions, payments, files and certificates stay in the database. Hidden patients drop out of search, the chart, today's queue, appointments, the prescription list, fee visits and sync. Sync sends only the id so a computer that already stored the patient removes the local copy. A prescription already shared with the patient can still be opened by its link. Doctors may lock or reassign only assistants they created or who share a chamber. Same-day follow-up dates book an appointment. Support is hidden on Patients pages so it does not cover names or Repeat.
- **Desktop patient / pharmacy Rx views:** Electron patient and pharmacy panels (`window.clinicalOSDesktop`) render a fuller pad. Browser panels use the web pad from Anik’s merge (chamber header, clinical notes, medicines, advice, follow-up, verify code, PDF download, and print). Share/verify JSON includes demographics, chamber, specialty, allergies, and verify clinical fields used by both surfaces. Desktop **Print** prints the calling panel window. Desktop patient **Download PDF** uses `clinical-os:save-pdf` (Chromium `printToPDF` + save dialog) so Bengali text stays intact.
- **Classic → Rx port status** (Zaman layout primary; keep Kawsar capabilities inside Rx):

| Capability | Status in Rx editor |
|---|---|
| Patient search + today’s queue | Done — Patient drawer |
| Follow-ups due | Done — Patient drawer section |
| Online medicine search + pharma-bind | Done — `MedicineSearch` shows the catalogue on the computer at once, then asks `/medicines/search` and uses the API order so a bound brand stays first (e.g. Amodis before Camlodin). The local catalogue stays when the API cannot be reached. Generic/Medicine toggle + Load more |
| Rx medicine cards + pad popover | Done — `MedicineCard` / `RxLinePopover` / ☰ menu; remarks print on the dose line. Remarks menu ticks use `.rxe-tick` (not `.rxe-check`, which is the Layout drawer checkbox row). `MedicineCard.tsx` exports only the card component so Vite Fast Refresh can update the desktop editor. Landed as merge `d8220ee` (revert with `git revert -m 1 d8220ee`) |
| Clinical Mic (CC/Hx/OE/Dx/Advice) | Done — AddBox / DictateAdvice |
| Drug Mic | Done — medicine search Mic always uses Whisper + Ollama formulary interpretation, same as classic workbench |
| Header EN/BN + print locale | Done — AppShell + `printData({ locale })` |
| Handwritten signature | Done — Patient bar → `padPrint` / profiles |
| Groups / templates / drafts / RxContentV2 | Done — Zaman editor |
| Print profiles (chamber paper) | Done — primary print path. QR field is drawn in the app. Admin can set a chamber default profile and manage any doctor's own profiles from Chambers. Old Page Setting moves over with `npm run print-profiles:migrate` in `apps/api`. |
| Offline save / print / later sync | Done — same outbox as classic workbench |
| CDSS / allergy override | Partial — editor `rxSafety` (align further with classic `cdss` later) |
| WhatsApp / next-patient after sign | Later — still classic-oriented product flags |
| Solo intake form | Later — Patient drawer “+ New” covers create+queue |
| Visit presets digit strip / ped-dose / Clinical tools dock | Deferred (classic-only until requested) |
| Page Setting / PadLayoutV1 | Legacy — redirected. Saved `User.padLayout` can be copied into a default print profile with `npm run print-profiles:migrate`. |
| Classic `WorkbenchPage` | Legacy — redirected; file kept for port reference |
- **Rx editor offline save (web + desktop):** The rest of the web doctor panel still needs the network to open patients, queue, and Accounts. There is no service worker. **Save** and **Save & Print** in the Rx editor follow the classic workbench: `POST /prescriptions/sign` first; on a network error the editor keeps the signed Rx on this computer, prints with a local verify code and share token, and queues `prescription.sign` (RxContentV2 `content`, client id, and `previousId` when the doctor saved a change) plus `queue.upsert` done. Drafts are cleared after that local save. The sync engine flushes the outbox when the connection returns. Sync sign marks the earlier Rx superseded when `previousId` is set. SMS still needs the server, so it waits until that Rx has synced. Reloading the page while offline is out of scope.
- **Solo doctor intake (no assistant / absent today)**: Desk status via Nest `GET /chambers/desk-status?chamberId=` + `PUT /chambers/assistant-presence` `{ chamberId, present }` (OrgSetting `clinic.assistantPresence.v1`, calendar-day). `hasAssistant` = any active ASSISTANT on `UserChamber`; desk-status also returns `assistants: [{ id, fullName }]`. The Rx Patient drawer (web and desktop) shows each assigned name (one name: “Zaman is assigned to this chamber.”; several names are listed). If the desk-status name list is empty, the line falls back to “Assigned to this chamber”. **Doctor** marks Present / Absent today (Patient section + Rx Patient drawer + PatientBar gates +Add). When assistant is present, PatientBar hides **+ Add patient** and labels the open action **Today’s serial**. Leaving Rx editor for Patients and coming back keeps the open patient for that browser tab; **Next patient** clears it. Switching the header chamber while an Rx is open keeps any unsaved writing as a draft, then reopens the visit flow for the new chamber so sign/print/queue stay on that chamber. Switching patients clears the previous pad, including vitals, so one patient’s BP cannot stay on the next patient. Today’s queue uses the Bangladesh clinic calendar day (`clinicDay`, UTC+6) via `todayVisitDate` / `todayVisitDateCandidates`, including when the API process is not in Asia/Dhaka. Empty queue shows one-click switch buttons when another assigned chamber holds today’s patients. Assistant **Create patient** also assigns today’s queue serial; doctor polls ~8s + focus. Intake Mic (`sttMode=intake`) still Chrome/Edge for EN/BN on classic solo forms.
- **Assistant management (doctor + admin)**: `GET/POST/PATCH /users` allows **DOCTOR** for **ASSISTANT** accounts in the same `clinicId` only — create, lock/unlock (`isActive`), set password, assign chambers. Chamber assign from the doctor panel is limited to chambers that doctor works in (other clinic chambers on the assistant are preserved); assigning a chamber that already has assistants confirms with their names first. Duplicate phone/email returns **409** with an explicit message (not a generic 500). Admin **Users** keeps full directory management. The directory is the first thing on the page; **Create user** is collapsed until needed. Row actions are **Lock**, **Password**, and **Chambers**. **Password** opens a modal for the new password and confirmation. **Chambers** opens a modal to search and assign chambers. Doctor UI: **Assistants** nav → `/#/assistants`.
- **Doctor chambers**: `POST/PATCH/DELETE /chambers` allows **DOCTOR** (requires `clinicId` on create); new chamber is auto-linked via `UserChamber`. Doctors may edit/delete only chambers assigned to them (`DELETE` soft-deactivates + unlinks). Doctor UI: **Chambers** nav → `/#/chambers` (rename the clinic, add / edit / delete / switch chambers; no pad-colour control on this tab). `GET/PATCH /chambers/clinic-name` reads and renames the clinic. Session refresh on focus / Sync now / Chambers page keeps the header switcher aligned across web + desktop. Clinic **ADMIN** (has `clinicId`) is limited to that clinic’s chambers, patients, prescriptions, users, audit, OTP logs, and appointments. Platform ADMIN / SUPER_ADMIN still see the full directory. The admin Chambers list shows each chamber’s clinic and doctors, and search matches those names, so several chambers named Default chamber can be told apart. Admin **Edit** opens a modal to change the chamber name, address, and fee. **Print profile** opens in a modal. Only SUPER_ADMIN can create or assign ADMIN.
- **Visit-fee POS / Accounts** (`apps/api/src/visit-fees`, doctor `/#/accounts` on web and desktop, desktop assistant till): Doctor chooses who collects (`PUT /visit-fees/settings` `{ manager: DOCTOR|ASSISTANT }`, default doctor). The designated collector takes cash, enters amount received, and the API stores fee / tendered / change plus a printable invoice (`POST /visit-fees/collect`). One **issued** receipt per queue visit (partial unique index + day lock; a second collect returns 409). The till marks a visit paid from that issued receipt even if another doctor in the same chamber collected it, so reprint still works. Skipped visits cannot be charged. Invoice list totals are summed from all issued rows in the range, not only the first page. If that list hits 2000 rows, Accounts says so and asks for a narrower date range. End of chamber day: `POST /visit-fees/day-close` snapshots totals into `chamber_day_closes` under the same lock; doctor Accounts shows daily / weekly / monthly / yearly income (`GET /visit-fees/income`) and invoice records (`GET /visit-fees/receipts`, void, reprint). VOID reprints are stamped VOID. After a successful collect, print or till-reload failures are reported separately so the invoice is not treated as uncollected. Doctor may reopen a closed day after confirm. Doctor Rx (web and desktop) shows **Close today’s chamber day** with an **i** button that explains the till close; a closed day can be reopened from that same bar. Assistant till stays desktop-only. Queue intake stores the typed fee, including `0`, or the chamber default when the fee is omitted.
- **Doctor profile**: `PATCH /auth/me` lets the signed-in doctor update **name / email / specialty / avatar** (`users.avatar_url`). Phone and BMDC stay locked (role/clinic are not shown on the Profile page). Doctor UI: **Profile** nav → `/#/profile`; round avatar + name in the header (near Sign out) open the same page.
- **Doctor assistants list scope**: Doctor `GET /users` (assistants) only returns assistants this doctor created (`audit_logs` `user.create` actor). Chamber assign UI uses a multi-select dropdown (Ctrl/⌘ for multiple) plus per-chamber **De-assign** chips. Assistants page refreshes on focus / interval / `cos:assistants-changed` so web + desktop stay aligned. Assistant desk reloads `/chambers` on focus / Refresh / 10s poll so new assigns appear in its chamber dropdown without a full app restart.
- **In-app dialogs**: Doctor panel uses `DialogProvider` (`cos-dialog`) instead of `window.confirm` / `prompt` / `alert` so confirms work the same in Chrome and Electron.
- **Chamber paper size**: Not edited on Chambers tab; A4/A5 lives on Rx editor (and classic workbench) and `PATCH`es `chamber.paperDefault` for the active chamber.
- **Store → doctor login**: `POST /auth/register-clinic` (and register-staff) creates the user immediately; login allows **ACTIVE or PENDING** subscription so a doctor can open their profile right after Store signup. A doctor who registers the clinic is assigned the plan they chose. If they choose none, the clinic is on the Free plan (`plan-free-seed`, ৳0). Free is a tour: the doctor can sign in and look around, and clinical actions such as writing a prescription stay locked until a paid plan is active. The first chamber is named **Default chamber**, not the clinic name. The doctor can rename the clinic and the chamber, and can add more chambers. The API writes any missing plan feature keys as on, matching the previous fallback, so Admin → Plans lists the same 26 keys as Super controls. On startup the API rewrites the Free plan to this tour feature set.
- **Doctor help slice**: handwritten **signature upload** (local `cos.doctor.signature.v1` → `prescriber.signatureDataUrl` via pad `data-logo`); demo **Dr. Ayesha Rahman** auto-loads sample sign (`public/demo/ayesha-rahman-signature.svg` / `installSampleAyeshaRahmanSignature`); **personal templates** (`+ Save mine`); **pediatric mg/kg helper** (age &lt; 12); **visit timeline** (Re-Rx); **follow-ups due** list in queue panel (`listMyPrescriptions` + `followUps.ts`). Allergy **NKDA** chip shows a hover popup with the full form (No Known Drug Allergies / BN). Smoke: `node scripts/smoke-doctor-assist.mjs`.
- **API client / toast hygiene**: doctor `request()` always uses `cache: "no-store"` and rejects non-JSON bodies with a clear path error (stale proxy bodies like literal `en` used to toast-spam). Workbench **20s queue poll** refreshes quietly (`refreshQueue({ quiet: true })`); identical red toasts dedupe for 25s. Rx editor panels/drawers sit above the sticky action bar so medicine hits stay clickable. `AppShell` wraps page content in `RouteErrorBoundary` so a render crash keeps the header and offers **Reload**. Assistant/admin sync badges use `pointer-events: none` (left edge) so they never cover Assign serial / footer actions. **Support FAB/dock** on Rx editor parks **bottom-left** (above the action bar) so it never covers Save & Print / Follow-up; header **×** close remains available on desktop.
- Seed ships sample guidelines / 3D anatomy / case studies / journals / how-tos + support phone numbers.

### 4.3 Still planned / ops

Live SMS credit + `AUTH_OTP_MODE=live`, external BMDC partner URL, and production `PUBLIC_API_URL` / first clinic installers for the API-hosted desktop feed ([`DESKTOP_UPDATE_FEED.md`](./DESKTOP_UPDATE_FEED.md)). Clinic-day UI acceptance (`docs/DEMO_CLINIC_DAY.md`) still outstanding (non-tech reviewer). SSLCommerz is wired for sandbox checkout; live merchant credentials and a public IPN URL are still an ops step. Offline Mark paid remains available. Engineering foundations now include DGDA sync, per-doctor discipline favorites, FHIR Bundle export, clinic billing/store, GitHub Actions CI, and desktop auto-update feed hosting — see [`DEFERRED_FEATURES.md`](./DEFERRED_FEATURES.md).

**Local networking note:** API listens on `0.0.0.0:3001` (override with `API_HOST`). All Vite panels bind `127.0.0.1` and default API URL is `http://127.0.0.1:3001` so Windows IPv6-only `localhost`/`::1` mismatches do not show false “API unreachable” badges.

**Demo seed:** `npx prisma db seed` (default `MEDICINE_SEED_LIMIT=0` = full DGDA ~50k drugs). Also seeds 8 specialty doctors, 5 assistants, 3 pharmacists, 2 admins + SUPER_ADMIN, company staff (`sales@`, `agent@`, `callcenter@`, `support@`, `analytics@`, `billing@` at `clinicalos.local`), 5 chambers with staff links, multi-allergy patients with weight/height/blood group/address/`chronicMeds`, today’s queue (statuses `waiting`/`current`/`done`), signed Rx samples, doctor favorites, library, and org banner. `GET /patients/:id` merges stored `chronicMeds` with brands from recent signed Rx.

**Company staff desk (web-admin):** Sales, Agent, Call center, Support, Analytics, and Billing are company roles beside clinic `ADMIN` and `SUPER_ADMIN`. They sign in to `apps/web-admin` and only see their desk. Super Admin and platform Admin keep the existing clinic tools and also see the company desk. Clinic Admin cannot open `/company/*`. Records live on the server: `company_doctors` (Lead → Demo → Trial → Confirmed → Regular → Irregular → Churned → Won back), `company_calls`, and `company_tickets`. Journey status does not lock clinic login. Agent referral codes can be entered on store clinic register. Analytics returns totals only. Billing can list subscriptions and payments and confirm a subscription; plan editing stays Super Admin. Apply migration `20261230120000_company_staff`. Doctor and assistant panels are unchanged.

**Admin panel help:** The left menu is grouped (Start here, Company work, Clinic setup, Medicines and content, Help and system). A role only sees the pages for that job, and empty groups stay hidden. Each page has a short line under the title and a circular **i** button (`apps/web-admin/src/help.js`) for the longer instructions. Company screens use plain step names, search, and step filters. Doctor journey lists records first; **Add a lead** and **Add staff** open modals. Today's calls shows why each row is due and a phone link. Role names in the header, Users, and Activity log are written in plain language.

**Authz / sync / ops hardening:** Queue requires `chamberId` + membership; serial allocation retries on unique collision; `PATCH /patients/:id` covers demographics + clinical chart (`weightKg`/`heightCm`/`bloodGroup`/`address`/`chronicMeds`/allergies/conditions — assistants cannot change clinical chart arrays); one `current` per chamber/day; `PATCH /queue/:id` to `done` calls the next waiting patient only when the chamber's queue setup has `autoCall` on (default off: staff press Call next); clinicians’ chambers membership-scoped; clinic ADMIN chamber/patient/Rx/sync scope; Rx sign doctor-only and chamber-assigned; sync allergy-safe upserts (incl. clinical fields) + assistant pull scope; `called`→`current`; maintenanceMode blocks mutating API (Super Admin + auth/health/share exempt); OTP demo cannot bypass without prior `requestOtp`, forced `live` in production; admin Login code help desk shows **full** OTP codes for SUPER_ADMIN and platform ADMIN; clinic ADMIN sees last-two masking and only that clinic’s phones. Login OTP email goes only to the account email, never a caller-supplied hint; anonymous `GET /medicines/search` rate-limited; JWT refuses a missing, `dev-secret`, `change-me…` or under-32-character secret in production, and both compose files need `JWT_SECRET` in `.env`. Login, OTP request and registration are limited per IP, and wrong passwords per account (10 per 15 minutes), counted in Redis, or per process without it; limits use `req.ip`, so `TRUST_PROXY_HOPS` (default 1) must match the proxies in front of the API. Doctor client: 401 clears session, a network or server error keeps the doctor signed in, outbox hydrate gated/merged, `syncPush` lock honored. OTP login looks up the account by the submitted phone only and always verifies the code against that account phone; doctors must send BMDC. Public `POST /auth/otp/request` no longer returns the account email. Assistants do not receive clinic invite codes from `/auth/me` or `/billing/me`. Assistant `GET /sync/pull` prescriptions are limited to assigned chambers. Pharmacist FHIR export requires the Rx verify code. New pharmacy verify codes are 16 hex characters; public verify masks the patient phone to the last four digits. Clinic ADMIN may create/re-role only doctors and assistants. Chamber default fees cannot be negative. Sync pull cursors do not skip a collection that hit `take`. Sync `queue.upsert` rejects a second waiting/current row for the same patient and day, and skipping the current patient auto-calls the next one when that chamber setup asks for it. Sync `patient.upsert` binds a new chart to a doctor the caller may use and does not reassign ownership on a later update. Clinic ADMIN patient create without a chamber is owned by a doctor of that clinic. HTTP and sync sign retry a colliding verify code or share token. Rx pad dates use the Bangladesh clinic day (UTC+6).

---

## 5. Modules — inventory, roles, maturity

<!-- AUTO:MODULE_INVENTORY:START -->
_This block is regenerated by `scripts/sync-developer-doc.py`. Do not hand-edit between markers._

| Module | Path | Role | Maturity | Present |
|---|---|---|---|---|
| clinical-os-api | `apps/api` | NestJS + Prisma API, RBAC, medicines, notify SMS/WA, PostgreSQL | Implemented (foundation) | yes |
| clinical-os-desktop | `apps/desktop` | Electron main/preload, IPC, encrypted SQLite, packaging | Implemented (Phase 0) | yes |
| web-admin | `apps/web-admin` | SUPER_ADMIN / ADMIN / company staff panel (users, chambers, doctor journey, calls, tickets, billing) | Implemented (foundation) | yes |
| web-assistant | `apps/web-assistant` | Assistant queue/serial/vitals/fees panel (desktop visit-fee POS till) | Implemented (foundation) | yes |
| web-patient | `apps/web-patient` | Patient Rx share pad with PDF download and print | Implemented | yes |
| web-pharmacy | `apps/web-pharmacy` | Pharmacy verify panel with full dispense view | Implemented | yes |
| web-doctor | `apps/web-doctor` | Doctor React/Vite shell (Rx editor, assistants mgmt, print profiles, Mic, library, helper, desktop Accounts POS) | Implemented (foundation port + v4 editor) | yes |
| web-store | `apps/web-store` | Public store: Windows download, plans, clinic register, staff invite join | Implemented (foundation) | yes |
| clinical-os-doctor | `app-templates/frontend/clinical-os-doctor` | Doctor HTML prototype (full Phase A–D speed UI; default Electron load) | Interactive prototype | yes |
| prescription-template-kit | `templates` | Schemas, forms, A4/A5 pads, PadRender (wired to workbench) | Implemented (foundation) | yes |
| repo-scripts | `scripts` | DGDA import, BodyParts3D anatomy import, BN PDF, developer-doc sync | Tooling | yes |
| loadtest | `loadtest` | k6 smoke + medicine search burst harness | Foundation harness | yes |
<!-- AUTO:MODULE_INVENTORY:END -->

### Module count (conceptual product modules)

See the auto inventory above. **Active product surfaces:** `apps/api`, `apps/web-*` panels, `apps/desktop` + doctor prototype, `templates` print kit.

---

## 6. Module dependencies and connections

### 6.1 Dependency graph

```mermaid
flowchart TB
  subgraph panels["Role panels"]
    ADMINP["web-admin"]
    ASST["web-assistant"]
    PAT["web-patient"]
    PHARM["web-pharmacy"]
    STORE["web-store"]
  end

  subgraph product["Doctor path"]
    DESKTOP["apps/desktop"]
    DOCTOR["clinical-os-doctor"]
    DEMO["demo-db.js localStorage"]
    APICLIENT["api-client.js"]
  end

  API["apps/api NestJS"]
  PG[("PostgreSQL")]
  REDIS["Redis"]
  NGX["Nginx LB"]
  PRINT["templates/"]

  ADMINP --> API
  ASST --> API
  PAT --> API
  PHARM --> API
  STORE --> API
  NGX --> API
  API --> PG
  API --> REDIS
  DESKTOP --> DOCTOR
  DOCTOR --> DEMO
  DOCTOR --> APICLIENT
  APICLIENT -.->|"optional ranked search"| API
  DESKTOP --> PRINT
```

### 6.2 Roles and panels

| Role | Panel | Notes |
|---|---|---|
| `SUPER_ADMIN` | `apps/web-admin` | Users, chambers, **medicine boost/rank**, **plans / subscriptions / releases**, audit |
| `ADMIN` | `apps/web-admin` | Users/chambers/audit; ranking view-only (no plan pricing) |
| _(public)_ | `apps/web-store` | Download installer, register clinic, join staff |
| `DOCTOR` | `apps/web-doctor` (+ Desktop) | Default **Rx editor** + **Assistants** / **Chambers** in nav; patient/queue/follow-ups/signature/Mic inside editor; JWT prescribe; Library/Helper/Anatomy; **Print profiles**; classic workbench + Page Setting redirected; HTML via `CLINICAL_OS_DOCTOR_UI=html`. **Accounts** (`/#/accounts`, web + desktop): visit-fee till, invoices, day close, income. Rx (web + desktop) has **Close today’s chamber day** |
| `ASSISTANT` | `apps/web-assistant` | Queue/serial/vitals/fees; patient sex includes Others; field headset dictation (Mic / Alt+M, Chrome/Edge only) + name spelling teach; Vite `/api` proxy + dynamic `apiBase()` (desktop inject); Electron Mic uses `dictateOnce` `mode=chrome`. Desktop assistant shows the visit-fee POS when the doctor assigns collection to the assistant |
| `PATIENT` | `apps/web-patient` | Share-token Rx pad: chamber header, clinical notes, medicines, advice, follow-up, verify code; Download PDF and Print. Electron (`window.clinicalOSDesktop`) uses the desktop pad, Chromium PDF save, and panel-window print |
| `PHARMACIST` | `apps/web-pharmacy` | Verify-code Rx view: latest-version banner, patient/doctor/chamber, diagnosis, medicines with generic/dose/duration/instructions, advice. Electron adds allergies and a fuller dispense layout |

### 6.3 How modules connect (runtime)

| From → To | Mechanism |
|---|---|
| Panels → API | `fetch` + Bearer JWT (`VITE_API_URL`; doctor browser/dev prefers Vite `/api` proxy) |
| API → PostgreSQL | Prisma (`DATABASE_URL`) |
| Nginx → API | Reverse proxy / least_conn (scale) |
| Desktop → Doctor UI | `loadFile` / `CLINICAL_OS_URL` |
| Doctor → Demo DB | `ClinicalOSDB` / `localStorage` |
| Doctor → API medicines | `ClinicalOSApiClient` when `CLINICAL_OS_API_URL` set |
| Import script → local DGDA pack | Python → `dgda-drugs.js`; seed imports subset into PG |

**There are no npm workspace links** between apps.

### 6.4 Live updates and Redis

**Path:** a write is saved in PostgreSQL, then the API publishes a signal through Redis, each API server passes it to its connected devices over an event stream, and each device reloads through the normal API. A signal says only `queue`, `appointments`, `patients`, `org`, `catalog`, `layout` or `signout`: never patient data.

- **Server:** `RealtimeService` (`apps/api/src/realtime`). Publish after the transaction, never inside it. Use `queueChanged`, `appointmentChanged`, `patientChanged`, or `clinicPlanChanged` for subscriptions. Sync writes to the queue without `QueueService`, so it publishes for itself.
- **Streams:** `GET /events?chamberId=` (signed in) and `GET /queue-screen/:key/events` (public, `queue` only). They are plain routes, not Nest `@Sse`, which answers 200 before the access checks finish. Each ends after about 15 minutes, so access is checked again.
- **Doctor app:** `src/lib/realtime.ts` has `onSignal` and `poll`. **Assistant app:** `src/realtime.js`. Polling stays as the backup: slow while connected, as before when not. `REALTIME_ENABLED=0` turns streams off.
- **Login codes and limits:** `otp-store.ts` and `RateLimiter`. Only a keyed hash of a code is in Redis. While Redis is down, code login answers 503 and password login works.
- **Cache:** `remember` in `common/shared-cache.ts` caches org controls, clinic subscriptions, public plans, shared medicine searches and facets, preset groups and summaries, dose rules and clinical settings. Entries normally last five minutes; subscriptions never last past the end of the paid period. PostgreSQL triggers (migration `20261228190000_cache_revisions`) change `cache_revisions` in the same transaction as every write, including seeds, scripts and direct SQL. Every cached read checks those revisions, so manual invalidation is not needed. Keys include a fingerprint of the running API build, separating deployments. To cache another table, add a database trigger for it and pass its domain to `remember`; include every query parameter and any user or clinic scope in the key (use `cacheKey`). Read-modify-write operations should read PostgreSQL directly. Do not cache patients, the queue, prescriptions, sessions or permissions.
- **Cache protection:** the cache holds at most 5,000 entries of up to 1 MB each. It stops adding entries when Redis uses 70% of its memory limit and removes only cache entries. If Redis or the revision table fails, reads go to PostgreSQL. `REDIS_CACHE_ENABLED=0` disables only this cache. `/ready` reports cache hits, misses and fallbacks.
- **Changes reaching panels:** each API server checks `cache_revisions` every two seconds and sends `org`, `catalog` and `layout` signals to its connected devices, even when Redis is down. All six web panels load `apps/shared/updates.mjs`, which checks public `GET /content-version` every 30 seconds and on focus, and shows a reload notice when a new web build is deployed without discarding unsaved work. API responses default to `Cache-Control: no-store`. Serve web apps with `infra/nginx/web-app.conf.example`: HTML is not stored, and hashed assets are cached permanently.
- **Background:** `MessageRetryService` sends failed login codes and shared prescriptions again; jobs hold only IDs. `PaymentRetryService` checks unfinished SSLCommerz payments every 5 minutes, and holds one for review when it cannot be confirmed for a day. `SMS_DAILY_LIMIT` (default 2000) stops a runaway SMS bill.
- **Redis never holds the only copy of clinic data.** Every key starts with `cos:`, and needs an expiry because the server runs with `noeviction`.

### 6.5 Staying signed in

The access token lasts 15 minutes; the app renews it with a refresh token that lasts 30 days and is replaced on every use. Each signed-in device is a row in `sessions` (PostgreSQL, so losing Redis signs nobody out), with only hashes of the refresh token.

- **Calling the API from an app:** never `fetch` with a token yourself. Doctor: `request()` or `authFetch()` in `api/client.ts`. Assistant and admin: `api()`. They all use `apps/shared/session.mjs`, which renews once for all tabs, repeats the request, and signs out only when the server refuses, never on a network error.
- **Where tokens are:** the access token in `localStorage`, so a reload works offline. The refresh token in a cookie scripts cannot read (`cos_rt_<app>`), or on the desktop in a file encrypted with Electron `safeStorage`.
- **Endpoints:** `POST /auth/refresh`, `/auth/logout`, `/auth/logout-all`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`. Doctors see their devices on the Profile page.
- **Lost answers and theft:** when the answer to a renewal is lost, asking again with the old token gives the same new one. Once the new token has been used, the old one ends the whole session.
- **Sessions also end** when a password is changed or a user is disabled. Open event streams close at the same moment.
- **Serving the web apps:** put the API under `/api` on each app's own address (`infra/nginx/web-app.conf.example`) and build with `VITE_API_URL=/api`. On a domain unrelated to the API's, browsers drop the cookie, so the app gets one 7-day login instead.
- **Older apps** that send no `app` field at login also get a 7-day login (`JWT_EXPIRES_IN`), and tokens from before sessions work until they run out.

### 6.3 IPC contract

Defined in `apps/desktop/src/shared/channels.ts`:

| Channel | Purpose |
|---|---|
| `clinical-os:app-info` | App name, version, platform, entry |
| `clinical-os:data-path` | Offline store root under `userData` |
| `clinical-os:print` | Native print dialog for the calling window (doctor shell or a panel) |
| `clinical-os:save-pdf` | Save the calling window as PDF (desktop patient Download) |
| `clinical-os:session-token-get` / `-set` | Refresh token of an app, encrypted by the operating system |
| `clinical-os:sync-status` | Live status from renderer sync engine |
| `clinical-os:open-external` | Open http(s) URLs only |

Security defaults: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.

---

## 7. Database & storage — where it is, how it works

### 7.1 Primary database: PostgreSQL (active)

| Item | Value |
|---|---|
| Engine | PostgreSQL 16+ (native install recommended; Compose image optional) |
| Connection | `DATABASE_URL` in root `.env` |
| ORM / migrations | Prisma — `apps/api/prisma/schema.prisma` + `prisma/migrations/` |
| Create DB | `scripts/setup-local-db.ps1` or SQL in [`LOCAL_SETUP.md`](./LOCAL_SETUP.md) |
| Migrate / seed | `npx prisma migrate deploy` then `npx prisma db seed` from `apps/api` |
| Locate locally | `localhost:5432`, DB `clinicalos`, user `clinicalos` (see `.env.example`) |
| Extensions | `pg_trgm`, `uuid-ossp` (setup script / `infra/postgres/init.sql`) |

**DGDA sync:** refresh offline pack with `scripts/import-dgda-medicines.py`, then `POST /medicines/dgda-sync` (SUPER_ADMIN) to upsert Postgres while preserving ranking / locks.

**Core tables:** `users`, `chambers`, `user_chambers`, `patients` (incl. `weight_kg`/`height_cm`/`blood_group`/`address`/`chronic_meds`), `medicines` (`search_rank`, `boost_score`), `prescriptions`, `medication_lines`, `queue_items`, `queue_setups`, `audit_logs`, `org_settings`.

**Medicine search order (Super Admin controllable):**

`ORDER BY boost_score DESC, search_rank ASC, brand ASC` — endpoints `GET /medicines/search`, `PATCH /medicines/:id/ranking` (SUPER_ADMIN only).

**Per-doctor ranking (M-05):** `doctor_items` (kind `term` / `med`) carries `use_count`, `last_used_at`, the stored decayed `score`/`score_at`, and the admin-owned `admin_adjust` (−100…100) and `pinned` (migration `20261224120000_doctor_item_admin_adjust`). In medicine search the admin nudge (+1000 pin, 10 × `admin_adjust`) is part of the doctor's own score in group (3) below.

For a signed-in doctor, results are then grouped: (1) pharma-bound products related to the search (`sponsored: true`, always first), (2) the brand typed in full, (3) the doctor's own medicines by score, (4) the rest. The rule is `apps/api/src/medicines/medicine-order.ts`, with an offline copy in `apps/web-doctor/src/catalog/medicineOrder.ts`: change both together.

**Doctor score (`doctor_items.score`, `score_at`):** saving a prescription (online or offline) counts one use of each medicine, term, item note (kind `note`) and medicine remark (`term` under `rxnote`) on it, except text with the patient's name or a phone number (`apps/web-doctor/src/doctorData/learn.ts`, sent as `doctorItem.used`). Each use adds 1, and the score halves for every 60 days without use. Correcting a saved prescription counts only what is new. Clicking a suggestion does not count.

**Notes from past prescriptions (once, after deploy):** `node scripts/fill-past-notes.mjs` previews, `--apply` writes, `--list` shows the texts. Uses `DATABASE_URL` (else `apps/api/.env`) and needs Node 22.18+, a repo checkout and `npm ci` in `apps/api`. It runs the editor's own rules (`doctorData/pastNotes.ts`) over SIGNED prescriptions, only raises counts, and leaves removed items out, so it is safe to repeat. Old-format prescriptions (no `content`) are skipped.

**Specialty editors (`apps/web-doctor/src/editor/sections`):** Eye glass (ophthalmology), Physiotherapy (orthopedics, physical medicine) and Diet chart (nutritionist) are pad sections under Rx, on by default for those specialties and available to others in Layout; each prints under its own title. Dentists get a **Dental chart** tab in Chief complaint and On examination. History opens as tabs: History, Groups, the specialty's own history, then Drug, Investigation, Personal, Family, Surgical, Others. A doctor's specialty text is matched to a family in `src/catalog/specialtyFamily.ts` ("Dentist" = `dentistry`), which also lists the usual generics for an empty medicine box. `apps/api/prisma/presets/top/` holds what each specialty writes most, best first; `npx prisma db seed` adds these and raises the score of seeded terms nobody has changed.

**How the editor searches:** from one letter, in every section. Terms (`catalog/textMatch.ts`, used by `catalog/search.ts` and `shared/rankTerms.ts`): a match may start any word ("pain", "back" and "back pain" all find Back pain), then inside a word; terms scored for the doctor's field come first. Medicines (`catalog/medicineMatch.ts`): name with strength or form as in DigitalRx ("napa 665", "napa 500mg"), inside a brand from 2 letters and inside a generic from 4. The API has the same medicine rule in `apps/api/src/medicines/medicine-match.ts`: change both together. Search text is folded once when the catalogue loads, so a keystroke is one scan. While the computer is online, medicine search and drug history still ask `/medicines/search` and keep that order, including when the local catalogue already has matches. The local list is the offline fallback.

**Section search boxes (`editor/sections/shared/searchBox.ts`):** every section's add box, the drug history and the medicine search behave as DigitalRx. The first letter typed becomes a capital. After a pick the focus, the list and the text stay, with the text selected so the next typing replaces it; dictation replaces it too. Leaving the box closes the list and keeps the text, and clicking back selects it. Esc clears the box. The list floats (`FloatList`), so closing it does not move the rows under it.

**My items (`/#/my-items`, doctor menu; `apps/web-doctor/src/my-items`):** lists everything remembered for the doctor by section (terms with their notes, medicines, usual doses) with search, remove and Undo. Works offline: `doctorItem.delete`, and `doctorItem.put` with the old use count for Undo. Removing a term removes its notes too. A removed item used again later starts from one use; a use from before the removal that arrives late is ignored. Ready-made presets are not affected.

**Tier 2 preset admin (`apps/web-admin/src/presets.js`; API `apps/api/src/presets/presets.module.ts`):** the Clinical presets page gains Groups (create shared preset groups, `POST /admin/presets/groups`; list and edit already existed), Dose rules (`GET/POST/PATCH/DELETE /admin/presets/dose-rules` and bulk `POST /admin/presets/dose-rules/import`, keyed by generic + form + strength; optional `childMgPerKg`, `childTimes`, `childMaxMg`, `childNote`, `renalEgfrBelow`, `renalNote`, `pregnancyNote`, rules in `presets/dose-rules.ts`; the doctor app keeps `GET /catalog/dose-rules` offline and shows it as a hint line and the ☰ **Dose guide** tab, where a used dose stays marked Check dose until confirmed) and Clinical settings (`GET/PUT /admin/presets/settings`: follow-up day list, vitals field list and ranking weights, stored in `org_settings`). Like terms import/edit, every mutation calls `assertPlatform`, so a clinic ADMIN (with `clinicId`) gets 403 on the shared catalogue.

**Preset details, CSV, medicine groups and templates:**

- **Term details:** Clinical presets → Terms → **Details** opens a modal to edit Bangla, code, sub-type, specialty and `meta` (`synonyms`, `valueOptions`, `unit`, `refLow`, `refHigh`, `sided`). Other `meta` keys from imported lists are kept (`mergeTermMeta` in `presets/term-csv.ts`). In the doctor app synonyms are searchable, On examination offers `valueOptions`, an investigation report fills `unit` and flags the result from the reference range while it is in that unit (`reportPatch`), and `sided` shows the side picker on investigations and diagnoses.
- **CSV:** `GET /admin/presets/terms/export` returns `{ csv, count }` for the current filters (up to 50,000). `POST /admin/presets/terms/import-csv { csv, dryRun }` adds new terms and updates existing ones by section + specialty + label. Columns missing from the file are left alone (`refLow` and `refHigh` go together) and nothing is deleted. The admin page always runs a dry run and asks before writing.
- **Medicine groups and templates:** preset groups also take section `rx` (medicines plus advice and follow-up) and `all` (a whole-prescription template whose lines each name their section). Rules are in `presets/group-items.ts`; each medicine is resolved against the medicine catalogue on save, so the doctor's line has its generic (repeated catalogue copies of the same product resolve to the top-ranked one). The doctor app converts them in `groups/apply.ts` (`contentFromLabels`, `contentFromTemplate`).
- **Clinical settings in the doctor app:** `catalog/clinical.ts` loads `GET /catalog/settings` with the catalogue and caches it in `localStorage`. Follow-up chips and the vitals grid (order, shown, label, placeholder) follow it. Vital units stay fixed, and a hidden vital with a value still shows. Defaults match the built-in layout. Ranking weights are stored but not applied by the doctor app.

### 7.2 Doctor prototype local store (still active)

| Item | Value |
|---|---|
| Technology | `localStorage` JSON |
| Keys | `clinicalos.demo.v1`, `clinicalos.demo.meta` |
| Code | `demo-db.js` |
| Purpose | Local EHR cache + offline outbox source; sync merges pull into this shape |

### 7.3 Offline desktop dirs (still empty placeholders)

`%APPDATA%\clinical-os-desktop\clinical-os\{db,cache,outbox}` — encrypted SQLite (`ehr.sqlite.enc`) + sync outbox via IPC. Not the PostgreSQL location.

### 7.4 Local DGDA pack (offline formulary file)

`app-templates/frontend/clinical-os-doctor/data/dgda-drugs.js` (~49,826 rows). Seed imports a subset into PostgreSQL (`MEDICINE_SEED_LIMIT`, default 3000). Workbench uses API ranking only when the doctor is **JWT-authed**; local demo (“Local demo only”) uses local fuzzy search.

### 7.5 Architecture poster

A2 landscape wiring & behavior map:

- File: [`docs/posters/clinical-os-data-flow-map.png`](./posters/clinical-os-data-flow-map.png)
- Layout: app cards (SEND/BACK/NEED **inside** each card) → Nest API hub → Postgres/local; clean arrows between columns
- Bottom: expected behaviors + trace recipes A (onboard) · B (clinic day) · C (offline)
- Regenerate: `python scripts/generate-architecture-poster.py` · print **A2 landscape** @ 100% size


### 7.6 Contract schemas (print kit)

| Asset | Role |
|---|---|
| `templates/schemas/prescription.schema.json` | Print/form payload contract |
| `templates/catalog/fields.json` | Master field list |
| `templates/catalog/fhir-mapping.json` | Future FHIR export guidance |
| `templates/forms/*.form.json` | In-app form templates |

---

## 8. How each major piece works

### 8.1 Desktop startup

```
npm run dev
  → tsc (src → dist)
  → electron .
  → dist/main/index.js
       → single-instance lock
       → ensureDataDirs()
       → registerIpcHandlers()
       → buildAppMenu()
       → createMainWindow({ entry, remoteUrl })
       → preload exposes clinicalOSDesktop
       → loadFile(doctor HTML) OR loadURL(CLINICAL_OS_URL)
```

| Env var | Effect |
|---|---|
| `CLINICAL_OS_ENTRY` | `login` (default) \| `doctor`/`workbench` \| `patients` \| `queue` \| `assistant` (opens assistant panel + doctor shell) |
| `CLINICAL_OS_OPEN_ALL` | `1` = open Admin, Assistant, Patient, Pharmacy, Store panels beside Doctor (dev/check) |

**Desktop Windows installer:** NSIS targets **x64 only** (`ClinicalOS-Setup-*.exe`). “This app can’t run on your PC” usually means the download was incomplete/corrupt (feed once had a **27-byte stub**), the file isn’t the NSIS installer (e.g. HTML/yml saved as `.exe`), or the PC is not x64 Windows. Rebuild with `npm run dist:win` in `apps/desktop`, publish via Admin → Desktop releases → **Publish update** (upload `.exe` + `latest.yml`). Real installers are tens of MB.

**Admin Desktop releases page:** `renderReleases` in `apps/web-admin/src/main.js` is a compact card view. Summary cards show the update feed, the build the store really offers (`GET /releases/latest`, flagged **Fallback** when the marked file is missing) and the newest build; each build is a card. When the marked latest file is missing, the fallback note is shown in full and a usable build offers **Use for store**. Publishing, **Register URL**, feed details and build details (**Make latest**) open in modals that stay open while a request runs. Help text sits behind the circular **i** button shared with the rest of the admin panel (`infoTipHtml` in `apps/web-admin/src/help.js`, placed inside the viewport; Escape closes it before the modal). The open admin module is kept in the URL hash, so refresh returns to the same page.

### DGDA medicine sync (official register)

- **Source of truth:** public Allopathic CSV export on the DGDA register linked from [dgda.gov.bd](https://dgda.gov.bd) → `http://180.211.137.202:9310/Allopathic/Medicine_Information_Ajax.php?action=export` (~41k rows). Override with `DGDA_REGISTER_EXPORT_URL`.
- **Super Admin:** Drug KB → **Scan official DGDA register** (`POST /medicines/dgda-sync?source=official`). Optional **Sync local pack only** uses `dgda-drugs.js`.
- **Scheduler:** API auto-sync every `DGDA_AUTO_SYNC_HOURS` (default 24); disable with `DGDA_AUTO_SYNC=0`. Status: `GET /medicines/dgda-sync/status`.
- Upsert preserves boost / searchRank / isActive; new DAR rows are inserted.
| `CLINICAL_OS_DOCTOR_UI` | `vite` (default) = `apps/web-doctor` · `html`/`legacy` = HTML prototype |
| `CLINICAL_OS_URL` | Optional remote UI (e.g. `http://localhost:5177` for React doctor) |
| `CLINICAL_OS_URL` | Load remote PWA instead of local HTML |

Path resolution (`paths.ts`):

- **Dev:** walk up to repo root → `app-templates/frontend/clinical-os-doctor` and `templates/`
- **Packaged:** `process.resourcesPath/ui/doctor` and `ui/print-templates`

### 8.2 Doctor UI pages

| Page | File | Job |
|---|---|---|
| Login | `login.html` | Demo OTP gate (`123456`) |
| Workbench | `workbench.html` | Compose Rx + Phase A–D speed UX (chips, templates, overlays, bilingual pad, share, metrics) |
| Patients | `patients.html` | Search / edit clinical chart / open chart |
| Queue | `queue.html` | Serial / waiting list |

Shared assets: `app.js`, `demo-db.js`, `drug-kb.js`, `rx-templates.js`, `metrics.js`, `pad-print.js`, `shared.css`, `data/dgda-drugs.js`.

### 8.3 Prescription compose → print (current)

1. Ensure demo DB; resolve active patient (session or queue “current”).
2. Seed the visit via **Visit presets** (syndrome seeds in `rx-templates.js` / personal “Save mine”) or add meds via DGDA search; last-used dosing restores per drug (`clinicalos.doctor.prefs.v1`). Presets fill content only — they are not print-layout pickers.
3. Compose mirrors the BD pad: **left** chief complaint / history / O/E / diagnosis / investigation+labs; **right** Rx lines / advice / follow-up / Sign+print. Autocomplete from seed corpus + learned phrases; prior Rx supports Re-Rx.
4. Demo allergy CDSS is **inline** (override with `Y` / dismiss `Esc`) — no browser `confirm()`.
5. Advice EN+BN phrase chips and follow-up day chips cut free typing on the action rail.
6. Keyboard path (Phase C): `Ctrl+K` / `Ctrl+Q` overlays (both always), `N`/`J` next and `P`/`K` prev queue, `1`–`6` visit presets, `?` cheat sheet — no Patients/Queue page reload for day-to-day flow.
7. Header **chamber switcher** updates `session.activeChamberId` (demo + API), filters queue by chamber, applies `paperDefault`, then loads that chamber’s current patient. When **auto chamber is on** (online + location allowed), doctor web/desktop selects the nearest assigned chamber whose Admin map pin + `geoRadiusM` contains the device (`useChamberGeoAuto`) and **locks** the chamber dropdown while matched on-site. When auto is **off**, the doctor’s manual chamber choice stays until they change it (no timed resume). Offline keeps the last chamber; desktop Electron grants `geolocation`.
8. **Sign & print** uses pad locale `en` / `bn` / `both`, then opens **Share** (API: patient link + QR; local: verify-code honesty). Next patient advances only on intentional Share dismiss (Esc / backdrop / Close) — opening Patient/Queue/Help while Share is up advances; re-opening the same overlay does not.
9. Phase D **metrics** (`metrics.js`) record open→sign duration, keystrokes, and reuse events locally (`clinicalos.metrics.v1`); view via `?` help.
10. Sync chip uses `sync-engine.js` + `POST /sync/push` when online; API-mode sign writes directly to Postgres.

### 8.4 Print template kit

1. Build payload conforming to `prescription.schema.json` (`meta.locale`: `en` | `bn` | `both`). Extra clinical fields for BD pads: `rx.clinicalHistory`, `rx.onExamination`, `rx.investigations` (string or string[]).
2. Choose paper (A5 default / A4) and locale (EN / BN / bilingual).
3. `PadRender.mount(...)` fills `print/shared/*.body.html` — bilingual skips `hide-en`/`hide-bn` and shows dual advice/instructions. **General pad** uses Bangladesh classic **L-layout**: doctor header → bordered patient strip (Name / ID / Age / Date) → left clinical sidebar (CC / History / O/E / Dx / Investigation) → right Rx list + advice + follow-up → chamber footer. Empty clinical blocks collapse via `data-collapse-empty`. Stable mounts (`data-pad-header` / `data-pad-strip` / `data-pad-left` / `data-pad-right-blocks` / `data-pad-footer`) let `applyPadLayout` rebuild columns from per-doctor **PadLayoutV1** (`meta.padLayout`).
4. QR / share URL points at the **patient app** (`CLINICAL_OS_PATIENT_URL`, default `http://localhost:5175/?token=…`), not raw API JSON.
5. Preview at `templates/preview/index.html` (local static server) includes Bilingual.

Doctor React workbench mirrors the same L-shape (clinical left / Rx right) and folds syndrome seeds into **Visit presets** (content only — not paper layout). Each major section has a speech-bubble **i** tip (`SectionTip` + `sectionTips.ts`) that shows simple EN or BN help from the workbench **Language** control. Allergy/flag toolbars share one aligned chip-height row. Print bridges: `apps/web-doctor/src/lib/padPrint.ts` and `pad-print.js`. Patient share view (`apps/web-patient`) shows a chamber pad with clinical notes, medicines, advice, follow-up, and the pharmacy verify code. **Download PDF** captures that pad (Bangla included) and **Print prescription** prints the pad only, on the chamber paper size. Pharmacy verify (`apps/web-pharmacy`) shows the same signed Rx details a dispenser needs, and `GET /prescriptions/verify/:code` now returns chamber, diagnosis, advice, follow-up, and content with the medicine lines.

**Page Setting** (`/page-setting` in `apps/web-doctor`, same shell on desktop): per-doctor pad control — header/footer 2–3 columns with bound or custom slots, patient-strip field toggles, left/right width slider, and drag-reorder of clinical blocks across columns (**Rx stays fixed** at the top of the right column). Layout JSON (`PadLayoutV1`) lives on `User.padLayout` via `GET/PUT /doctors/me/pad-layout`, with `localStorage` cache + offline save (`padLayout.ts`). Sign+print attaches `meta.padLayout`; live A5 preview on the settings page uses the same `PadRender` path.

### 8.5 Packaging

`npm run dist:win` in `apps/desktop`:

1. Compile TypeScript.
2. electron-builder packs `dist/**` + copies doctor UI and `templates/` into `extraResources`.
3. Output: `apps/desktop/release/ClinicalOS-Setup-<version>.exe` (NSIS).

### 8.6 Admin / role panels

- Live ops: `apps/web-admin` (and other `apps/web-*` panels) against the Nest API.
- **Super controls** (SUPER_ADMIN only): org brand colors, feature locks, medicine search blocklist; Users lock; Drug KB medicine lock/ranking. Doctor features lists every clinic lock. Clinic ops lists the eight front-desk switches; changing either copy updates the other. A lock takes effect only when Super controls and the clinic plan both allow it, and a clinic or doctor scope lock can turn it off for that clinic or doctor alone. The clinic and doctor pickers in that section are searchable. The page fills the remaining width, same as Pharma bind. Each section has an i button that opens the how-to text in English or বাংলা. Changes save automatically (`PUT /org/controls` with only the changed fields, one request at a time): checkboxes at once, colors after a short pause, typed text on Enter or blur. Turning on maintenance mode asks for confirmation, invalid values are not sent, and leaving the page saves pending edits first.
- **Search blocklist** (`apps/api/src/org/blocklist.ts`, mirrored in `apps/web-doctor/src/catalog/blockRules.ts`; keep both in step): `org.controls.v1.searchBlockRules[]` holds up to 100 `{ kind, value }` rules. `brand` matches that exact brand (typed names may carry a form prefix or dose); `generic` matches the ingredient as whole words, combinations included; `company` matches that company across its plants; `term` is a substring match and is how earlier plain terms are kept. `PUT /org/controls` takes `searchBlocklist: { rules }` (or legacy `{ terms }`); `searchBlocklist[]` mirrors the values for older clients. The admin picker (`apps/web-admin/src/blocklist.js`) gets suggestions and search results from `GET /org/controls/blocklist-choices?q=` (in-memory catalog in `blocklist-catalog.ts`, refreshed every 10 minutes) and lists blocked items in a dropdown with a remove button each. The API filters `GET /medicines/search`. `GET /org/public` sends the rules and, for signed-in doctors, `blockedBrands` (up to 8,000 names) so a medicine known only by name is caught too. In the doctor app (`src/catalog/blocklist.ts`) blocked medicines are left out of online and offline search, Generic mode, empty-box suggestions, the doctor's own saved medicines, free-typed names, the alternate and replacement pickers, templates, groups, copies from past visits and drafts, and prescribing fields in specialty forms. Templates, groups and copies skip them and say which. Saving is refused while the pad holds a blocked medicine. Drug history still accepts a typed name, but it cannot be copied to Rx. Signed prescriptions are not changed.
- **Max Rx lines offline:** the doctor app keeps the limit and blocklist in localStorage (`cos.doctor.rxLimits`) and checks both before every save, online or offline. `/sync/push` also rejects an over-limit `prescription.sign`. A prescription signed before the limit was last lowered may still use the earlier limit (`org_settings` key `org.rxLimitChange.v1`). `prisma/seed.ts`, which runs on every Docker API start, keeps the saved limit and blocklist. For local development against another API, start the admin or doctor Vite server with `COS_DEV_API=http://127.0.0.1:<port>`.
- **Admin-managed print profiles:** Admin → Chambers → **Print profile** opens a modal that lists the chamber's doctors (`doctors[]` in `GET /admin/print-profiles`) and opens the doctor app's own print profile pages for one doctor. Those sources (`apps/web-doctor/src/print-profiles`) are bundled into a separate admin entry, `print-admin.html`, shown in an iframe, so the admin build needs `apps/web-doctor/src` beside it and any new npm package used there must also be added to `apps/web-admin/package.json`. `apps/web-admin/vite.config.js` swaps the doctor's client, auth, realtime and signature modules for shims in `src/print-admin/`. The client shim exports `getSession`, which returns no doctor session inside the print frame. The iframe sends requests over `postMessage` to the admin page, which forwards them to `/admin/print-profiles/doctors/:doctorId` (`GET context`, plus the same list/get/create/update/default/delete routes as `/print-profiles`). The API acts with that doctor's ownership rules, limits clinic admins to their clinic's doctors, and audits changes as `print_profile.admin.*`. A signature uploaded by an admin is stored in `config.signature`, takes precedence over the doctor's local signature, and is dropped when a profile is copied as the chamber's shared default.
- **Users / Chambers scale:** `GET /users?q&role&status&page&take` returns `{ items, total, page, take, pageCount }`. `GET /chambers` stays a full array when unpaged (compat); pass `page`/`take`/`q` for `{ items, total, … }`. Admin Users uses search + filters + pagination and a chamber **typeahead multi-select** (chips) instead of dumping every chamber as checkboxes. Chambers admin list is likewise paged/searchable.
- **Medicine catalog + directories:** Admin Drug KB is a dense paged table (`GET /medicines?page&take`). Audit, OTP help desk, and sync issues are paged. Login code help opens on **Active codes** (`GET /auth/otp/logs?status=active|used|expired|all`). Doctor library lists articles first, with search, kind, and published filters, and **Edit** opens a modal that saves through `PATCH /library/:id`. Clinical presets **Details** opens the same kind of modal. Audit search uses `GET /audit?q=`. Medicine catalog keeps DGDA update behind **Update the catalog from DGDA**. Sync issues show readable status and issue labels, and a closed case offers **Reopen**. Choosing a Clinical presets section clears the previous search; an empty Diet chart explains that doctors still see the built-in food list. Doctor Patients and `GET /patients` return `{ items, total, page, take }`; workbench drug search has **Show more matches**.
- **Admin plain language:** Chambers / dashboard messaging status never shows `dry-run`, `.env`, or provider `console` labels — practice vs live wording for clinic staff.
- **Demo seed bind:** `prisma/seed.ts` turns pharma bind on for Dr Ayesha Rahman with Amodis / Amlodipine / Square. Search `amlodipine`, `amlod`, or a rival brand such as `camlodin` shows Amodis first. A reseed keeps that pin.
- **Pharma bind (multi-product):** `org.controls.v1.pharmaBindRules[]` — each rule is brand + generic + optional company + doctor targeting. One doctor may appear on many rules (e.g. Ayesha → Amodis + Seclo). A brand typed in full stays above the pin. Search activates a pin only when the query relates to that brand/generic, or a **rival brand** sharing the bound generic is typed — not from incidental generics in the result page. Spotlight ad fields never auto-create search binds. Flat `pharmaBind*` fields sync from rule `[0]`; legacy flat PUT only applies when no rules exist yet. Admin: a sponsor panel can add one company's brands together. Products show as a compact grid of cards (brand, generic, company, search preview, audience) across the remaining page width, and **Add product** / **Edit** open a modal editor (Remove asks for a second click; closing with incomplete changes keeps the last complete version); each section has one toolbar row with its heading, on/off switch, and search; the Pharma bind page itself scrolls with the mouse wheel; Products and Spotlight each have a search filter so a brand, generic, company, ad title, or doctor can be found and the assigned-doctor count is visible; catalog dropdown help sits behind the official circular info button; spotlights (`apps/web-admin/src/spotlights.js`) are a grid of cards (thumbnail, eyebrow, title, caption, click link, audience, own on/off) under one master switch. **Add spotlight** holds a draft until title, image and doctors are given, then creates it off, uploads the image and turns it on. The modal of a saved spotlight autosaves and can remove it; doctors who already have another active spotlight are marked and cannot be picked while this one is on. Against an older API only its single spotlight is editable; the click link accepts only full http(s) URLs (all that desktop `openExternal` allows) and commits on blur, Enter, or close, keeping the previous link when invalid; modals stay inside their forms and hold off background refreshes while open, and saves are queued in order; **bound doctors** use a searchable typeahead (`GET /users?role=DOCTOR&q=…`) and assigned doctors open in a dropdown with a remove control, whose result list floats above the page — never a full clinic card grid; enabled+empty rules / selected+no doctors blocked. Product binds **auto-save** (no Save binds button). Doctor web and desktop poll `GET /org/public` (~2s) and live `/medicines/search` so a new bind ranks on the next search without a refresh. Spotlight is a screen ad on login, classic workbench, and the default Rx editor; never printed. Login and Rx editor use a light official placement with a Sponsored label. Login keeps a full-width creative; on the Rx editor the ad is a compact strip (image up to 84px tall on desktop and 68px on phones) directly below the pad inside `.rxe-stage`, so the prescription comes first on every screen size.
- **Doctor pin / boost (M-05):** Clinical presets → **Doctor pin / boost** tab (`apps/web-admin/src/doctor-scores.js`). Pick a doctor, then an editor list (cc, `hx.<subtype>`, oe, inv, dx, plan, adv, fu, or medicines). The table shows that doctor's own items in the order they see them. **Pin** (always first), **Boost** / **Lower** (±5 to `DoctorItem.adminAdjust`, −100…100), **Reset**, plus "Reset this section" / "Reset all for this doctor". Items the doctor has not used can be added from the catalogue (`/admin/presets/terms`, `/medicines`) or as typed, pinned or boosted (`useCount` 0, `clientUpdatedAt` epoch so the doctor's own edits win). API: `apps/api/src/doctor-items/doctor-scores.ts` → `GET /admin/doctor-scores/sections`, `GET /admin/doctor-scores/:doctorId`, `GET …/items?section&q&take`, `POST …/adjust { section, key | item, action: pin|unpin|boost|lower|reset }`, `POST …/reset?section`. SUPER_ADMIN and ADMIN; a clinic ADMIN only sees doctors of their clinic. Audit: `doctorScores.*`. `adminAdjust` / `pinned` are admin-owned (doctor sync never writes them). Any update bumps the row `rev`, so the doctor's `GET /doctors/me/items` pull (sign-in, every 5 min, back online) carries them, with the stored `score`/`scoreAt`. Doctor ranking (`itemRules.ts`): score = stored decayed score (60-day half-life, `item-score.ts`) + `adminAdjust`; pinned first; an item lowered to ≤ 0 drops out of the doctor's own list (platform order applies). Medicines: the admin nudge (+1000 pin, 10 × `adminAdjust`) is added to the doctor's own score in `orderMedicines` on both the server (`ownScores`) and the offline client (`ownScore`), after sponsored and brand-typed-in-full.
- **Per-doctor spotlights** (`apps/api/src/org/spotlights.ts`): `org.controls.v1.spotlights[]` (up to 200) plus master switch `spotlightsEnabled`; no migration. A doctor has at most one enabled spotlight (409 otherwise); spotlights that are off may overlap. There is no default spotlight: every spotlight targets selected doctors, a doctor without one sees nothing, and `targetMode: "all"` is rejected (400). A stored "all" spotlight is kept, turned off and unassigned. Writes take a PostgreSQL advisory lock. SUPER_ADMIN: `POST /org/spotlights`, `PUT|DELETE /org/spotlights/:id`; `GET /org/controls` lists them with `imageUrl`. The previous single ad becomes the entry `legacy`; flat `sponsor*` fields and `/org/controls/sponsor-image` act on the first entry for older admin builds. Reseeding keeps saved spotlights. Before sign-in the login screen asks public `POST /org/sponsor/login` with only the id of the last doctor signed in on that device (`cos.doctor.lastDoctorId`). A device nobody has signed in on shows no spotlight, what is typed in the form has no effect, and the answer never names the doctor. The client never shows a cached spotlight loaded for another doctor or before sign-in.
- **Spotlight image upload:** Super Admin uploads one creative per spotlight (`POST|DELETE /org/spotlights/:id/image`; deleting turns that spotlight off). **Bytes are never stored in the database** — originals live only under `apps/api/uploads/sponsor/items/<id>/` (`current.json` + `spotlight-*.{png,jpg,…}`; the `legacy` one stays directly in `uploads/sponsor/`; override with `SPONSOR_UPLOAD_DIR`). `org.controls.v1` stores enable/targeting flags only; image URL for doctor/admin is **resolved from disk** via `GET /org/sponsor-image/:id` (`/org/sponsor-image` for `legacy`). Same file serves **desktop + web** (no per-panel copy). Admin **Browse folder (thumbnails)** for Downloads-style picks; saved spotlight fields **auto-save**. Doctor web and desktop poll `/org/public` (~2s) so targeting and enable/disable apply without a refresh. `GET /org/public` is `Cache-Control: no-store`.
- **Panel cache busting:** Admin Vite sets `VITE_APP_BUILD`, hashed production assets, `Cache-Control: no-store` in dev/preview, and one hard reload when the build stamp changes. Production hosts must serve `index.html` with `no-cache` and hashed `/assets/*` as immutable.
- Unused vendor UI kits were removed from `app-templates/` to keep clones lean.

---

## 9. Implemented vs planned checklist

| Capability | Status |
|---|---|
| Electron host + secure preload | Done |
| Doctor login / workbench / patients / queue (demo) | Done |
| Doctor JWT login → shared Postgres queue/patients/sign | Done (Phase 1 skeleton) |
| Admin dashboard recent prescriptions | Done — official KPI cards; `GET /prescriptions?days=1\|3\|7\|15\|30` lists every Rx created in that Bangladesh clinic-day window; medicine-system counts open from the Medicines card hover and close when the cursor leaves that card |
| Assistant register patient + queue | Done — sex Others + Mic field dictation |
| Voice BD name pronunciation lexicon | Done — built-in Murshid→Morshed etc. + teachable `cos.voice.nameFixes.v1` (Name field → Save spelling) |
| DGDA drug search (~50k local + PG ranked) | Done |
| Demo EHR in localStorage | Done (fallback) |
| Native print IPC | Done |
| NestJS API + Prisma + PostgreSQL | Done (foundation) |
| JWT RBAC (6 roles) | Done |
| SUPER_ADMIN medicine ranking | Done |
| Admin / Assistant / Patient / Pharmacy panels | Done (foundation) |
| Local Postgres + Nest API (no Docker required) | Done |
| Optional Compose + Nginx scale profile | Available (optional) |
| k6 load-test harness | Done |
| Offline `db/cache/outbox` folders | Done — encrypted SQLite under `userData/clinical-os/db` (+ localStorage fallback) |
| Online/offline sync engine | Done — JWT push/pull, LWW + idempotent Rx, Rx editor and classic offline API-sign fallback, flush lock, dead-letter, encrypted outbox (`scripts/smoke-sync.ps1`) |
| Encrypted SQLite local store | Done — sql.js + AES-256-GCM (`ehr.sqlite.enc`) |
| Workbench → PadRender print | Done (foundation) — `pad-print.js` + IPC read asset; strip shows short `displayId` (8-char) |
| Chamber pad branding (logo / accent / A4·A5) | Done — chamber fields + admin edit + pad header |
| SMS/WhatsApp notify gateway | Done (dry-run console; Twilio/MSG91/Meta ready via env) |
| Workbench speed UI (favorites, chronic chips, last-used, advice/follow-up chips, inline CDSS, next patient) | Done (Phase A) |
| Specialty / syndrome templates + complaint autocomplete + partial re-Rx | Done (Phase B) — expanded specialty visit presets + Clinical tools sheets |
| Workbench keyboard path + shortcut help + patient/queue overlays | Done (Phase C) |
| Bilingual pad (`meta.locale: both`) | Done |
| Header chamber switcher | Done |
| Location auto chamber (online geofence) | Done — chamber lat/lng/`geoRadiusM` + doctor `useChamberGeoAuto` + admin pins + Electron geolocation permission |
| Share modal (patient link + QR + WhatsApp/SMS) | Done — overlay + `POST /prescriptions/:id/share` gateway |
| Phase D local metrics (open→sign, keystrokes, reuse) | Done |
| Real OTP + BMDC auth | Done (foundation) — SMS+email OTP, admin OTP support log, BMDC format/external |
| Immutable Rx versions + SMS/WA | Done foundation — share gateway; buy provider credit to go live |
| Patient PDF download (share view) | Done — browser captures the pad with html2canvas + jsPDF; desktop patient panel saves a Chromium PDF and prints that panel window |
| Doctor React/Vite shell (`apps/web-doctor`) | Done — pad print, Phase A–D speed UI, EHR merge, conflicts; Electron default |
| Sync conflict board (admin) | Done — cases + ack/close (`GET/PATCH /sync/conflicts`) |
| Desktop auto-update | Done — API feed + quiet hourly/wake checks; toast restart / install-on-quit; Admin + publish script |
| Doctor hassle UX | Done (additive) — remember-PC login / password unlock; allergy chips; WhatsApp + auto-next after sign; Ctrl+Enter; friendlier sync chip |
| Phase 2 CDSS depth | Done — DDI, pregnancy/lactation, renal/hepatic, duplicates; lab-aware renal/hepatic/glycemic; Flags chips |
| Lab / LIS attach | Done — `lab_observations`, patient labs API, LIS ingest, workbench quick picks + flag inference + CDSS feed |
| Bangla dictation | Done — Mic·EN/BN Chrome/Edge on every field except English medicine search; clinical pronunciation repair; one lifestyle Advice field |
| Local Whisper STT (desktop) | Done — bundled embeddable Python in `runtime/` + sidecar v1.4 + formulary catalog; **medicine search only** (Whisper + Ollama). All other Mic use Chrome/Edge |
| Local LLM assistant (Ollama Qwen3-4B) | In progress on `feat/local-ai-agent` — portable Ollama + models in `runtime/`; Helper IPC; CDSS stays rules; web has no Ollama |

| Visit-flow toggles | Done — After-sign chips + Shortcuts (?): WhatsApp / next patient; WA-without-phone opt-in (off by default) |
| Doctor UI EN/BN labels | Done — `lib/i18n.tsx` + Language control (web + desktop); persists `cos.doctor.locale` |
| Doctor signature on pad | Done — Upload sign in workbench header; prints via `signatureDataUrl` |
| Doctor Page Setting (pad layout) | Done — `/page-setting`, `PadLayoutV1`, `GET/PUT /doctors/me/pad-layout`, render apply |
| Personal Rx templates | Done — `+ Save mine` / ★ chips (this PC) |
| Pediatric mg/kg helper | Done — classic workbench row, and Rx editor medicine ☰ **Dose guide** when age &lt; 12 |
| Dose guide (child, kidney, pregnancy) | Done in code — shows only what the reviewer entered in admin **Dose rules**; no rules are seeded |
| Preset term details, CSV, medicine groups, templates, clinical settings | Done — admin Clinical presets and doctor Rx editor |
| Specialty clinical modules | Done — Clinical tools dock · 16 specialty sheets; Rx editor specialty forms (dental, ENT, ortho, gynae, breast, eye, oncology, cardiology, diabetes, endocrine, paediatrics, rheumatology, vascular, surgery) |
| Clinical calculators | Done — BMI/BMR/BSA/TDEE/IBW/MAP/eGFR/CHA₂DS₂-VASc/GCS/APGAR/ASDAS/TNM/QTc; Rx editor O/E row also has GCS, and specialty exams add QTc, CHA2DS2-VASc, APGAR and ASDAS |
| Dose schedule strip (fraction chips) | Done — DoctorKoi-style 0…6 + custom + nested more; EN/BN digits |
| Visit timeline + follow-ups due | Done — timeline Re-Rx; queue-panel due list |
| Optional PgBouncer | Done — `docker-compose.pgbouncer.yml` + `infra/pgbouncer/` |
| Doctor Helper (text/voice ask + contacts) | Done — `POST /helper/ask`, Helper dock in web-doctor |
| Helper system diagnose (plain English) | Done — `POST /helper/diagnose`, migration/API error translation |
| Doctor Library (guidelines / anatomy / case studies / journals) | Done — admin CRUD + doctor photo magazine reader + CASE_STUDY + BodyParts3D 3D Anatomy studio (PDF optional) |
| Admin staff ↔ chamber assignment | Done — `chamberIds` on user create/update + admin Users UI. Doctors and assistants must keep at least one chamber; create/update/store join reject an empty assignment. |
| Admin Users/Chambers bulk directory | Done — paginated/searchable `GET /users` + `GET /chambers?page&take&q`; searchable chamber multi-select (chips) |
| Admin medicine catalog density + paging | Done — dense Drug KB table + page/take; audit/OTP/sync paged; doctor patients paged; Rx search “Show more” |
| Admin ops summary | Done — `GET /ops/summary` + dashboard signals (conflicts, OTP/notify mode). Super Admin / Admin dashboard drops the API/DB and Unassigned staff cards, uses larger KPI tiles, and shows practice-mode Clinic status only outside production. Production API refuses demo BMDC and console-only notify. |
| Field headset dictation (assistant + doctor) | Done — Web Speech Mic on fields; desktop Electron media permission; sex “Others”; Alt+M |
| Super Admin micro-controls (colors, locks, blocklist) | Done — `org.controls.v1` + admin Super controls; doctor/assistant `/org/public`; 26 feature locks including clinic ops and specialty sections; per-clinic and per-doctor `featureScopeLocks`; banner, max Rx lines (offline too), blocklist picker by generic/brand/company, medicine/user locks; multi-product `pharmaBindRules[]` + per-doctor spotlights (`spotlights[]`), both managed only on Admin → Pharma bind |
| Clinic store + plan subscriptions | Done — `web-store` :5180; SSLCommerz sandbox checkout; invoices; doctor/desktop Clinic plan; Super Admin ledger; offline Mark paid. Plans store every Super controls feature key and do not cap doctors or assistants. A self-registered doctor gets the plan they chose, or the Free tour if they choose none, and a chamber named Default chamber. Admin Subscriptions is a filtered table, and seed fills it with named demo clinics |
| DGDA auto-import upsert | Done — `POST /medicines/dgda-sync` + admin Drug KB button; ranking preserved |
| Per-doctor discipline favorites | Done — `doctor_medicine_prefs` + prefs API; search boost by specialty |
| FHIR R4 Bundle export | Done — `GET /prescriptions/:id/fhir` |
| CI pipeline | Done — `.github/workflows/ci.yml` (API, doctor, admin, doc sync) |

---

## 10. Entry points & common commands

New collaborators: **[`CONTRIBUTOR_SETUP.md`](./CONTRIBUTOR_SETUP.md)** and root **[`CONTRIBUTING.md`](../CONTRIBUTING.md)**. One-shot Windows bootstrap:

```powershell
powershell -File scripts/bootstrap-dev.ps1 -SetupDb
```

```bash
# Local DB (once) — see docs/LOCAL_SETUP.md
# powershell -File scripts/setup-local-db.ps1

cp .env.example .env

# API (native Postgres; no Docker)
cd apps/api && npm install && npx prisma migrate deploy && npx prisma db seed && npm run start:dev

# Panels
cd apps/web-admin && npm install && npm run dev
cd apps/web-store && npm install && npm run dev   # public store :5180

# Desktop
cd apps/desktop && npm install && npm run dev

# Local STT / LLM smoke (desktop machine)
# powershell -File scripts/start-local-stt.ps1 -Install
# powershell -File scripts/smoke-local-stt.ps1
# Install Ollama (once), then:
# powershell -File scripts/prepare-desktop-runtime.ps1
# powershell -File scripts/prepare-desktop-runtime.ps1 -WithModels
# powershell -File scripts/smoke-local-llm.ps1
# node scripts/export-stt-drug-catalog.mjs
# powershell -File scripts/smoke-stt-drug-catalog.ps1
# cd apps/desktop && npm run dist:win

# Load test (API already running)
k6 run loadtest/k6-smoke.js

# Regenerate DGDA pack / docs
python scripts/import-dgda-medicines.py
python scripts/sync-developer-doc.py --note "..."
```

VS Code: task `desktop:dev`, `docs:sync-developer`.

---

## 11. Source map (key files)

| Concern | Path |
|---|---|
| Electron boot | `apps/desktop/src/main/index.ts` |
| Window load | `apps/desktop/src/main/window.ts` |
| IPC handlers | `apps/desktop/src/main/ipc.ts` |
| UI / data paths | `apps/desktop/src/main/paths.ts` |
| Preload bridge | `apps/desktop/src/preload/index.ts` |
| Channel names | `apps/desktop/src/shared/channels.ts` |
| Demo DB | `app-templates/frontend/clinical-os-doctor/demo-db.js` |
| Doctor API client (JWT) | `app-templates/frontend/clinical-os-doctor/api-client.js` |
| PadRender print bridge | `app-templates/frontend/clinical-os-doctor/pad-print.js` |
| Drug search | `app-templates/frontend/clinical-os-doctor/drug-kb.js` |
| Workbench UI | `app-templates/frontend/clinical-os-doctor/workbench.html` |
| Rx templates / phrase corpus | `app-templates/frontend/clinical-os-doctor/rx-templates.js` |
| Phase D metrics | `app-templates/frontend/clinical-os-doctor/metrics.js` |
| Clinic-day demo script | `docs/DEMO_CLINIC_DAY.md` · `scripts/demo-clinic-day.ps1` |
| Rx schema | `templates/schemas/prescription.schema.json` |
| Pad renderer | `templates/print/shared/render.js` |

---

## 12. Coding conventions for this repo

1. Prefer extending `apps/desktop` for the doctor shell; do not reintroduce legacy Electron stubs under `app-templates/`.
2. Keep IPC channel names in `shared/channels.ts` as the single source of truth.
3. Do not put secrets in the repo; `.env*` is gitignored.
4. Treat `templates/` as the legal pad contract — prefer changing catalog/schema/locales over one-off HTML hacks.
5. When replacing localStorage, preserve the **shape** of `ClinicalOSDB` entities so UI migration is incremental.
6. Keep `app-templates/` limited to the live doctor HTML prototype (`clinical-os-doctor`); put new product UIs under `apps/` (React doctor = `apps/web-doctor`).
7. **Update this handbook** whenever architecture, storage, modules, or tech choices change (see §13).
8. Rx editor CSS class names stay unique per widget: Layout checkbox rows are `.rxe-check`; remarks-menu tick boxes are `.rxe-tick`.

---

## 13. Keeping this document up to date

### 13.1 Automatic / semi-automatic system

| Mechanism | What it does |
|---|---|
| `scripts/sync-developer-doc.py` | Scans the repo and rewrites machine-maintained blocks (module inventory, package versions, IPC channels, data-dir notes, changelog stub) |
| `.cursor/rules/update-developer-doc.mdc` | Instructs Cursor agents to update narrative + run the sync script after code changes |
| VS Code task `docs:sync-developer` | One-click refresh of auto sections |
| Optional pre-commit | See script `--check` mode to fail if auto blocks are stale |

### 13.2 When you must update manually

Update the **narrative** sections (not only run the script) if you:

- Add/remove a module or change how modules connect  
- Introduce a real database, ORM, or migration  
- Change startup flow, env vars, or IPC semantics  
- Ship a new capability that moves an item in §9  
- Change packaging / `extraResources` paths  

### 13.3 Changelog

<!-- AUTO:CHANGELOG:START -->
| Date | Change |
|---|---|
| 2026-12-30 | Admin panel grouped menu, i-button help, and beginner-friendly company screens |
| 2026-12-30 | Add company staff roles and doctor journey desk to web-admin |
| 2026-12-29 | Merge Anik admin search, cards, spotlights, blocklist, plan registration, and row-action modals |
| 2026-12-29 | Hide a deleted patient from clinic lists and from computers that already synced them |
| 2026-12-29 | Keep online medicine search on the API order so a bound brand stays first |
| 2026-12-28 | Patient records: attachments, certificates, barcodes, summary, delete; sponsor medicines, highlighter and basic reports |
| 2026-12-29 | Admin print-profile build exports getSession from the client shim |
| 2026-12-29 | Admin row actions open chamber, user, library, and preset edits in a modal |
| 2026-12-29 | Admin modules after Subscriptions are easier to search, edit, and act on |
| 2026-12-29 | Admin modules after Subscriptions are easier to search, identify, and edit |
| 2026-12-29 | Super controls clinic and doctor lock pickers are searchable |
| 2026-12-29 | Plan edit modal labels the store listing checkbox |
| 2026-12-29 | Doctor store registration uses the chosen plan, or the Free tour, with a Default chamber |
| 2026-12-29 | Plans no longer limit doctors or assistants |
| 2026-12-29 | Super controls how-to text opens from i buttons |
| 2026-12-29 | Admin Subscriptions uses filtered tables and named demo clinics |
| 2026-12-29 | Self-registered doctors join the Free plan with a Default chamber |
| 2026-12-29 | Super controls locks appointments, clinic ops, specialty sections, WhatsApp, and one clinic or doctor |
| 2026-12-29 | Super controls Doctor features now lists all clinic feature locks |
| 2026-12-29 | Spotlights only for assigned doctors; blocklist picker enforced across the Rx editor; Max Rx lines offline; seed keeps both |
| 2026-12-29 | Admin manages a doctor's print profiles from Chambers; Super controls auto-save |
| 2026-12-29 | Multiple spotlights: each doctor gets their own ad on the login screen and below the Rx editor |
| 2026-12-29 | Rx editor sponsored ad is now a compact strip below the prescription pad |
| 2026-12-29 | Spotlight is managed only on Pharma bind, including eyebrow and click link; removed from Super controls |
| 2026-12-29 | Desktop releases: compact cards, modals, and shared i help buttons |
| 2026-12-29 | Fix: keep Open buttons inside Subscriptions payment cards |
| 2026-12-29 | Pharma bind: compact product and spotlight cards with modal editors |
| 2026-12-28 | Add a maintained production deployment to-do list |
| 2026-12-28 | Make Redis caching follow transactional PostgreSQL revisions and notify all panels of deployments and data changes |
| 2026-12-27 | Move the demo clinic to Clinic Plus so store signup can add a doctor |
| 2026-12-27 | Alert when a Chrome/Edge Mic is pressed offline; fix medicine group saves and rxnote synonyms |
| 2026-12-27 | Admin preset term details, CSV import/export, medicine groups, templates and clinical settings in the doctor app |
| 2026-12-27 | Medicine Mic uses Whisper + Ollama formulary matching; fix Chrome/Edge dictation, store download and admin Pharma bind |
| 2026-12-27 | Add Bengali deployment and scaling plan PDF |
| 2026-12-27 | Dose guide: child, kidney and pregnancy advice from admin dose rules |
| 2026-12-27 | Print profiles: QR field, chamber default, and page setting migration |
| 2026-12-26 | Print profiles: page setting migration, QR field, chamber default |
| 2026-12-26 | Plans and Subscriptions use compact cards with create, edit, and detail modals |
| 2026-12-26 | Super controls page fills the remaining width like Pharma bind |
| 2026-12-26 | Pharma bind assigned doctors open in a dropdown with a remove control |
| 2026-12-26 | Pharma bind Products and Spotlight have search filters with assigned-doctor counts |
| 2026-12-26 | Pharma bind page scrolls as one surface so the mouse wheel always moves the page |
| 2026-12-26 | Doctor login and Rx editor spotlight use a light official sponsored placement |
| 2026-12-26 | Pharma bind and spotlight auto-save; doctor web/desktop apply live without refresh |
| 2026-12-26 | Pharma bind doctor search results float above clipped table overflow; catalog help uses the official circular info button |
| 2026-12-26 | Pharma bind Products and Spotlight use full page width; catalog hint is an info button |
| 2026-12-26 | Doctors and assistants require a chamber; dashboard hover close; practice status hidden in production |
| 2026-12-26 | Admin dashboard: larger official KPI cards, date-filtered prescriptions, medicine hover cards |
| 2026-12-26 | Document Rx editor specialty forms, oncology treatment and child dose after PR 20 |
| 2026-12-26 | Prescription editor: chemotherapy mg/m2 doses, child dose, breast receptors and BI-RADS, glaucoma fields, GCS, QTc, CHA2DS2-VASc and APGAR |
| 2026-12-24 | Oncology: treatment tab, cancer staging, histopathology reports and therapy dates |
| 2026-12-24 | Prescription editor: breast, eye, oncology, cardiology, diabetes, endocrine, paediatrics, rheumatology, vascular and surgery forms |
| 2026-12-24 | M-05 Doctor pin / boost: admin per-doctor ranking of terms and medicines (DoctorItem.adminAdjust / pinned) |
| 2026-12-24 | Always put pharma-bound medicines first in search results (online and offline) |
| 2026-12-24 | Bring Anik Tier 2 preset admin (groups, dose rules, clinical settings) onto main; platform-only guard on new mutations |
| 2026-12-24 | Add Tier 2 Admin features: preset Groups CRUD, Dose rules, and Clinical settings |
| 2026-12-24 | Rx editor items: one row each with duration, note and the section's own fields (replaces the box under the list) |
| 2026-12-24 | scripts/fill-past-notes.mjs fills doctors' notes and medicine remarks from saved prescriptions |
| 2026-12-24 | My items page: doctors see and remove what the Rx editor remembers, with Undo; a removed item used again starts from one use |
| 2026-12-24 | Notes and medicine remarks are remembered per doctor and suggested, never with the patient's name or phone |
| 2026-12-24 | Doctor item score (counted on save) ranks medicine and term suggestions; sync queue keeps new ops and separates doctors |
| 2026-12-24 | Appointments: unique open direct booking per day now covers confirmed/room_in (was 'booked') |
| 2026-12-24 | Queue page simplified (no appointments) with Announcement that pauses visits; screen setup with layouts, colours, doctor card, software name, sponsor and large clock |
| 2026-12-24 | Appointments: Room in replaces Arrived and keeps the queue's "Now seeing" patient in step (Room in, Write Rx, Rx editor pick, call) |
| 2026-12-23 | Patients: several referrers and a home chamber tag. Appointments: discount, statuses (confirmed, arrived, completed, follow-up, no-show, cancelled), date range list, Write Rx |
| 2026-12-23 | Visit types New / Follow-up / Report with a chamber fee for each; fee shown and editable when booking, carried to the queue; name, mobile and age required to book |
| 2026-12-23 | Fix PR 12 multi-dose/alternate edge cases. |
| 2026-12-22 | Queue: entering the room always announces, stale calls stay silent after reconnect, slower names, LAN test script, drawer Back button |
| 2026-12-21 | Seed keeps Dr Ayesha Amodis/Amlodipine search bind on |
| 2026-12-21 | Rx editor medicine search waits for pharma-bind API order |
| 2026-12-21 | Rx editor offline save, print, and outbox sync like classic workbench |
| 2026-12-21 | Hardened sync queue, patient ownership, appointment reschedule, and Rx code retries |
| 2026-12-21 | Clear open Rx on header chamber switch and separate collect reload errors |
| 2026-12-21 | Closed remaining auth, tenant, queue, and Accounts defects |
| 2026-12-21 | Hardened visit-fee till, clinic-day dates, and clinic ADMIN tenant scope |
| 2026-12-21 | Show doctor Accounts on the web panel |
| 2026-12-21 | Show Rx chamber-day close on web and desktop |
| 2026-12-21 | Desktop Accounts UI polish and Rx chamber-day close |
| 2026-12-21 | Desktop visit-fee POS: accounts till, invoices, day close, income |
| 2026-12-21 | Bring Anik SSLCommerz billing onto main beside Zaman queue work. |
| 2026-12-21 | Style clinic billing buttons and activate SSLCommerz payments automatically. |
| 2026-12-21 | SSLCommerz sandbox checkout and richer plans, subscriptions, invoices for web and desktop. |
| 2026-12-20 | Appointments page: book, change and cancel visits by day |
| 2026-12-20 | Queue page with lanes and drag and drop, voice calls, waiting-room screen and its setup |
| 2026-12-20 | Keep the open Rx patient, clear vitals on patient switch, and list today's queue by clinic calendar day |
| 2026-12-20 | Voice input: only medicine search uses Whisper+Ollama; every other Mic uses Chrome/Edge |
| 2026-12-20 | Merged Anik web patient and pharmacy prescription pads into main |
| 2026-12-20 | Desktop patient and pharmacy panels show fuller Rx pads; patient download/print uses the panel window |
| 2026-12-20 | Patient and pharmacy web panels show a fuller prescription; patient can download and print the pad |
| 2026-12-20 | Post-merge QA: Patients tab restored, scoped patient search, Repeat/follow-up, catalogue ranking, assistant/admin session expiry |
| 2026-12-19 | web-doctor: Patients tab and patient page (GET /patients/mine, GET /patients/:id/chart), one-row header, same-generic question, several When choices, old prescriptions repeat without invented dose details |
| 2026-12-19 | Web Patient drawer shows assigned assistant names like desktop. |
| 2026-12-19 | Desktop Patient drawer shows assigned assistant name from desk-status. |
| 2026-12-19 | Imported BodyParts3D CC BY 4.0 atlas into Anatomy studio and Postgres |
| 2026-12-19 | Restore doctor desktop Rx editor after Fast Refresh; add route error boundary |
| 2026-12-19 | Fix Layout drawer overlap: remarks ticks use rxe-tick, not rxe-check |
| 2026-12-19 | Merge Zaman Rx editor medicine cards, generic search, and popover (revert: git revert -m 1 d8220ee) |
| 2026-12-17 | Fix desk-status route; gate PatientBar +Add; primary button hover contrast |
| 2026-12-17 | Doctor owns Present/Absent; empty queue shows chamber-switch when patients are elsewhere |
| 2026-12-17 | Assistant create auto-queues; shared desk presence gates doctor intake; faster doctor queue refresh |
| 2026-12-17 | Assistant Mic always Chrome/Edge (web + desktop); no Whisper on assistant desk |
| 2026-12-17 | STT v1.4.7 mic device retry + deassign chip white hover; web Mic falls through on device -1 |
| 2026-12-17 | Dialogs, chamber paper in Rx, store login PENDING, de-assign, assistant chamber refresh |
| 2026-12-17 | Doctor assistants multi-select + creator-scoped list; profile trim |
| 2026-12-17 | Doctor profile page + avatar; PATCH /auth/me |
| 2026-12-17 | Chamber UI polish; duplicate phone 409; cross-window chamber refresh; shared-chamber assign warn |
| 2026-12-17 | Doctor chamber edit/delete; soft-delete API |
| 2026-12-17 | Doctors can add their own chambers from the Chambers page |
| 2026-12-17 | Doctor Assistants page + admin Change password; scoped /users for DOCTOR |
| 2026-12-17 | Doctor and admin can manage clinic assistants (create, chambers, lock, password) |
| 2026-12-17 | Doctor solo intake when no assistant or not present today: fee+vitals in Rx Patient drawer |
| 2026-12-17 | Support FAB parks bottom-left on Rx editor so it does not cover Save & Print |
| 2026-12-17 | Fix Support dock close on desktop Rx editor (raise dock + header X) |
| 2026-12-17 | Consolidate on Rx editor: hide classic/Page Setting; port signature, follow-ups, Mic |
| 2026-12-17 | Remove duplicate Patients/Queue nav; language switch in doctor header |
| 2026-12-17 | Quiet queue toast spam; STT embeddable import path; Rx panel z-index; sync-badge click-through |
| 2026-12-17 | Merge v4 Rx editor + print profiles; default doctor home /rx-editor; keep classic workbench Mic + API pharma-bind search |
| 2026-12-15 | Contributor bootstrap script + CONTRIBUTOR_SETUP / CONTRIBUTING guides |
| 2026-12-15 | Collapse Patient section on doctor workbench by default |
| 2026-12-15 | Chrome for clinical chart EN+BN; faster helper; drug Mic accent; Labs no Mic |
| 2026-12-15 | Remove Mic from Labs Quick |
| 2026-12-15 | Solo intake Mic=Chrome EN+BN; remove sex Mic project-wide |
| 2026-12-15 | Solo intake: aligned fields + Mic on all; intake STT no drug polish |
| 2026-12-15 | Doctor solo intake: per-chamber has-assistant + create/queue from Patient section |
| 2026-12-15 | Remove Mic from তদন্ত; clarify offline queue depends on local API |
| 2026-12-15 | Lab value Mic follows Prescription Language (BN→Chrome/Edge) |
| 2026-12-15 | Clinical Mic·BN follows Prescription Language; remove voice-hint banner |
| 2026-12-15 | Mic·BN=Chrome/Edge speech; Mic·EN=Whisper+Ollama polish |
| 2026-12-15 | STT v1.4.5 Mic·BN anti-loop (collapse/reject syllable hallucinations) |
| 2026-12-15 | STT v1.4.1 faster Mic: beam=1, shorter silence end, timing fields |
| 2026-12-15 | Fix desktop Mic stop/Helper IPC, panel apiBase inject race, STT 409 cache |
| 2026-12-15 | Web Mic prefers local Whisper sidecar on same PC; fallback to browser speech |
| 2026-12-15 | CLINICAL_OS_OPEN_ALL opens all role panels beside Doctor for implementation checks |
| 2026-12-15 | Self-contained desktop runtime: bundled Python + portable Ollama |
| 2026-12-15 | Desktop first-run Whisper+Ollama bootstrap; Helper local LLM wiring |
| 2026-12-15 | STT formulary drug_catalog (~42k brands) for spoken drug-name catch-up |
| 2026-12-15 | Local Ollama Qwen3-4B assistant-layer smoke on feat/local-ai-agent (CDSS stays rules) |
| 2026-12-14 | BD clinical pronunciation lexicon for Fexo/Seclo and chamber brands |
| 2026-12-14 | Fix Seclo mishear cyclo→Seclo in local STT + doctor Mic repair |
| 2026-12-14 | Local STT v1.2: live status, clinical repair, soft gain, silence tuning |
| 2026-12-14 | Harden local Whisper STT: VAD stop, PCM transcribe, ready wait, dictateStop |
| 2026-12-14 | Local faster-whisper STT sidecar for desktop Mic |
| 2026-12-14 | Advice Mic·EN/BN follows Prescription Language |
| 2026-12-14 | Restore Mic·EN / Mic·BN labels and Shift+click language toggle |
| 2026-12-14 | Restore single-engine Mic after dual EN/BN race broke capture |
| 2026-12-14 | Dose form-canonical + single Advice + Mic auto EN/BN |
| 2026-12-14 | NKDA allergy chip hover popup with full form |
| 2026-12-14 | Clinical tools specialty sheet: larger vertical gaps between sections |
| 2026-12-14 | Doctor web+desktop Language now translates UI labels (EN/BN) like assistant |
| 2026-12-14 | No-phone patients: skip WhatsApp/SMS link forward by default (opt-in WA without phone) |
| 2026-12-14 | Assistant EN/BN UI, Mic language, tip icons |
| 2026-12-14 | Footer 3-col: QR centered in middle column |
| 2026-12-14 | Pad patient strip: short ID, single line |
| 2026-12-14 | DoctorKoi-style dose schedule strip on Rx lines |
| 2026-12-14 | Fix rx-line frequency chips single-line layout |
| 2026-12-14 | Doctor Clinical tools: 16 specialty sheets + calculators; sales battle card |
| 2026-12-14 | Doctor Page Setting pad layout (PadLayoutV1 + /page-setting) |
| 2026-12-14 | SectionTip i-icons EN/BN + aligned allergies toolbar |
| 2026-12-14 | Doctor Page Setting — per-doctor PadLayoutV1, pad mounts, Sign+print apply |
| 2026-12-14 | BD L-layout general Rx pad + workbench clinical/Rx compose mirror |
| 2026-12-12 | Remove clinic cash ledger (receipts, cash-up, revenue share) |
| 2026-12-12 | Assistant Save spelling uses single Name field (no dual teach inputs) |
| 2026-12-12 | Clinic cash ledger + BD voice name repairs (Murshid→Morshed) |
| 2026-12-12 | Official DGDA CSV sync + auto schedule; fix corrupt 27-byte desktop installer feed |
| 2026-12-12 | Admin spotlight empty-state + clear image; feat-grid/pad actions layout; x64 NSIS; default brand colors restore |
| 2026-12-12 | ENTRY=assistant loads Vite doctor shell beside panel; stale Vite without /api proxy caused Not Found login |
| 2026-12-12 | Assistant logout; doctor login split into Phone+OTP vs Password unlock |
| 2026-12-12 | Assistant Vite /api proxy + desktop dictateOnce for Mic; fix Failed to fetch |
| 2026-12-10 | Sample signature for demo doctor Ayesha Rahman |
| 2026-12-10 | Doctor prescription UI locked to single --fs-ui font size |
| 2026-12-10 | Desktop Mic uses Chrome/Edge Web Speech helper for accuracy; SAPI fallback |
| 2026-12-10 | Absolute PowerShell path for Windows dictation; FLAGS custom input inline |
| 2026-12-10 | Desktop preload: sandbox off so clinicalOSDesktop/dictateOnce exposes; doctor Mic never Web Speech in Electron |
| 2026-12-10 | Doctor Mic never falls through to Web Speech in Electron; Windows SAPI only |
| 2026-12-10 | Desktop Windows SAPI dictation for Electron mic |
| 2026-12-10 | Doctor help: signature, personal templates, ped dose, timeline, follow-ups |
| 2026-12-10 | Phase 2 polish: dictation accuracy + lab-aware CDSS |
| 2026-12-10 | Phase 2 CDSS/lab/dictation/visit toggles |
| 2026-12-10 | Phase 2 foundations: CDSS depth, lab/LIS, BN dictation, visit toggles |
| 2026-12-10 | Doctor hassle UX additives + docs |
| 2026-12-10 | Doctor UX: remember login, allergy chips, WhatsApp + auto-next after sign |
| 2026-12-10 | Harden quiet desktop updater (double-init, download skip, offline preserve) |
| 2026-12-10 | Quiet desktop auto-update: hourly/wake checks, toast restart, install-on-quit |
| 2026-12-10 | Harden API-hosted desktop update feed + smoke verification |
| 2026-12-10 | API-hosted desktop update feed at /updates/desktop; publish script + Admin upload |
| 2026-12-10 | Poster spacing: ink-bottom margins after titles; NEST API : 3001 one line; compact route stack |
| 2026-12-09 | A2 wiring poster: SEND/BACK inside cards, measured wrap, no overflow |
| 2026-12-09 | A3 wiring poster: SEND/BACK inside cards, no mid-pipe overflow |
| 2026-12-09 | A4 wiring poster: true print-pt fonts for arm-length readability |
| 2026-12-09 | Restore A4 portrait wiring poster with SEND/BACK pipes and traces |
| 2026-12-09 | Single A3 architecture poster v6; remove swimlane/BPMN/process multi-sheet set |
| 2026-12-09 | Poster v5 handbook: fill-page layouts and clipped-footer fix |
| 2026-12-09 | Poster v5: fill-page layouts, wide API strip, no clipped footers |
| 2026-12-09 | Poster v4 layout fix: measured text spacing so titles no longer overlap bodies |
| 2026-12-09 | Poster set v4: five A3 sheets with large readable type plus cover |
| 2026-12-09 | Poster set v4: three A3 sheets with large print type plus cover index |
| 2026-12-09 | Poster v3: arrow z-order fix + restore SEND/BACK wiring page |
| 2026-12-09 | Workflow poster: BPMN swimlane, process map, VSM, PERT, system data flow |
| 2026-12-09 | Non-tech A4 poster with supersampled print-sharp typography |
| 2026-12-09 | A4 portrait poster: readable fonts, section purpose, share-token behavior |
| 2026-12-09 | A4 poster fills page; remove blank footer stretch |
| 2026-12-10 | Phase 2 foundations: deeper CDSS, lab/LIS attach, BN dictation, visit-flow toggles |
| 2026-12-10 | Doctor UX: remember-PC login, allergy chips, WhatsApp + auto-next after sign (layout preserved) |
| 2026-12-10 | Fix quiet updater: no double-init, skip while downloading, preserve offline in-flight state |
| 2026-12-10 | Quiet desktop updates: hourly/wake checks, toast restart, install-on-quit (no blocking dialog) |
| 2026-12-10 | Harden update feed: Vite-safe feed URL, BOM YAML parse, upsert releases, smoke script |
| 2026-12-10 | API-hosted desktop update feed (`/updates/desktop`) + publish script/Admin upload |
| 2026-12-09 | A4 poster: fill-height store column, content-tight |
| 2026-12-09 | A4 architecture poster content-tight (no blank bands) |
| 2026-12-09 | Architecture poster resized to dense A4 landscape |
| 2026-12-09 | Redraw architecture poster as labeled wiring diagram |
| 2026-12-09 | Poster local-store keys aligned with full panel inventory |
| 2026-12-09 | Add wall data-flow architecture poster under docs/posters |
| 2026-12-08 | Pharma bind product/spotlight sections scroll in-place instead of growing the page |
| 2026-12-08 | Admin selection chips use rectangular radius tokens (not pills) |
| 2026-12-08 | Pharma bind: searchable doctor chips + Add-product padding |
| 2026-12-08 | Compact Pharma bind product table + panel footer spacing |
| 2026-12-08 | Bugfix: bind activation, spotlight migration, BN instructions, admin save guards |
| 2026-12-08 | Rx language EN|BN only; fix freq row overlap/spacing |
| 2026-12-08 | Multi-product pharma bind: pharmaBindRules[] + admin add/remove cards |
| 2026-12-08 | Plain EN/BN medicine frequency for patients (replace OD/BID chips) |
| 2026-12-08 | Spotlight image on disk only; enable toggle syncs to desktop via /org/public |
| 2026-12-08 | Spotlight: disk-only image folder, live enable sync on doctor desktop/web, folder thumbnail picker |
| 2026-12-08 | Spotlight: original-quality image upload (no URL field) |
| 2026-12-08 | Dense paging, full OTP codes, auto-chamber lock, clear clinic banner |
| 2026-12-08 | Auto chamber: no 20-min pause; lock select when on-site match |
| 2026-12-08 | Admin Login code help desk shows full OTP for support |
| 2026-12-08 | Dense paginated Drug KB + audit/OTP/sync; doctor patients paging |
| 2026-12-08 | Admin plain-language Chambers/ops; Pharma catalog dropdowns; panel cache busting |
| 2026-12-08 | Admin Users/Chambers: paginated search APIs + chamber typeahead multi-select |
| 2026-12-08 | Port Pharma bind catalog comboboxes + facets/pharmaBind from client-demo to main |
| 2026-12-08 | Normalize checkbox size/color (exclude from full-width input styles) |
| 2026-12-08 | Admin form spacing: stack gaps for pharma/super-controls field rows |
| 2026-12-08 | Location auto chamber select when online (lat/lng geofence) |
| 2026-12-08 | Part B Admin pharma bind + sponsorCompany search re-rank (pulled to 8 Dec) |
| 2026-12-08 | Doctor Library photo magazine reader (hero/figures/key points; PDF optional) |
| 2026-12-06 | Refresh ENTRY_POINTS and workflows for web-doctor, store, entitlements |
| 2026-12-06 | Patient clinical fields + PATCH, queue promote-on-done, share overlay advance race fix |
| 2026-12-05 | Fix rx-line Mic/dose alignment to shared control height |
| 2026-12-05 | Project-wide Noto Sans + Noto Sans Bengali typography |
| 2026-12-05 | Organize admin billing + store registration screens |
| 2026-12-05 | Bugfix: clinic plan enforcement, platform ADMIN login, store proxy |
| 2026-12-05 | Clinic store, plan subscriptions, desktop releases |
| 2026-12-05 | Patient PATCH, queue serial retry, maintenance gate, OTP redact, search rate-limit |
| 2026-12-05 | Close remaining bug-hunt items: serial retry, patient PATCH, OTP, maintenance, rate-limit |
| 2026-12-05 | Bug hunt follow-up: 401 offline false-positive, assistant pull scope, ownerDoctorId |
| 2026-12-05 | Bug hunt follow-up: 401/session, assistant sync scope, ownerDoctorId, syncPush gate |
| 2026-12-05 | Bug hunt: queue/chamber authz, sync allergy wipe, called→current, Rx doctor-only |
| 2026-12-05 | Full DGDA seed + multi doctor/chamber/assistant roster |
| 2026-12-05 | Rich clinical demo seed: allergies, multi-case patients, queue, chronicMeds |
| 2026-12-05 | Fix Windows IPv4 Vite bind + CORS for 127.0.0.1 panels |
| 2026-12-05 | DGDA sync, doctor prefs, FHIR export, CI; org controls already in tree |
| 2026-12-05 | Pharma spotlight: bind product to selected doctors via sponsorTargetMode/sponsorDoctorIds |
| 2026-12-05 | Pharma spotlight: image-first under queue, doctor-only not on pad |
| 2026-12-05 | Doctor desktop polls /org/public; rebuild for Super Admin locks |
| 2026-12-05 | Admin Super controls EN/BN usage guides + language switch |
| 2026-12-05 | Compact Super controls admin UI (2-column sections) |
| 2026-12-05 | Pharma product spotlight on workbench Add medicine + login |
| 2026-12-05 | Expanded Super Admin controls: maintenance banner, ops locks, max Rx lines |
| 2026-12-05 | Super Admin micro-controls verified (org public/controls, medicine lock, blocklist) |
| 2026-12-05 | Super Admin micro-controls: org colors, feature locks, medicine/user lock, search blocklist |
| 2026-12-05 | Medicine catalog top-up + desktop Vite `/api` inject; Add medicine UX |
| 2026-12-05 | Helper system diagnose + plain-English error translation |
| 2026-12-05 | Fix sync push attempts validation; Electron mic permission |
| 2026-12-05 | Desktop Electron grants mic for field dictation |
| 2026-12-05 | Sync push strips client `attempts`; Electron grants mic for dictation |
| 2026-12-05 | Field headset dictation + sex Others (assistant/doctor) |
| 2026-12-05 | Staff chamber assignment + ops summary; deferred features list |
| 2026-12-05 | Unified clinical control system: equal-height segments, 34px rhythm, admin/doctor formal chrome |
| 2026-12-05 | Formal clinical UI: segmented controls, restrained chrome across doctor/admin |
| 2026-12-05 | Helper reply quality + Library/3D studio bugfixes and teach tour |
| 2026-12-05 | Library CASE_STUDY + first-party 3D Anatomy studio (R3F) |
| 2026-12-05 | Doctor UI light clinical chrome and workbench padding |
| 2026-12-05 | Allow doctor Vite :5177 in CORS (desktop Failed to fetch) |
| 2026-12-05 | Doctor browser/dev prefers Vite /api proxy |
| 2026-12-05 | Doctor browser/dev uses Vite /api proxy by default |
| 2026-12-05 | Fix helper greeting/validation, library 404s, Helper/Library UX bugs |
| 2026-12-05 | Doctor UI light clinical chrome, workbench panel padding |
| 2026-12-05 | Allow doctor Vite `:5177` in CORS (fixes desktop Failed to fetch) |
| 2026-12-05 | Fix helper greeting/validation, library 404s, doctor Helper/Library UX bugs |
| 2026-12-05 | Doctor Helper text/voice + Library guidelines/anatomy/journals with seed |
| 2026-12-05 | Auto-update, conflict cases, optional PgBouncer; defer live SMS with clinic-day |
| 2026-12-05 | React doctor Electron default: pad print, Phase A-D, EHR merge, conflict board |
| 2026-12-05 | Harden online/offline sync: JWT push, offline sign outbox, smoke test |
| 2026-12-05 | React/Vite doctor shell (apps/web-doctor) foundation port |
| 2026-12-05 | Sync pull cursor + LWW conflict polish for multi-device |
| 2026-12-05 | OTP dual SMS+email delivery and admin OTP support log |
| 2026-12-05 | OTP issue/verify + BMDC format verification; clinic-day acceptance deferred to human reviewer |
| 2026-12-05 | Audit fixes: CDSS API tags, demo search gate, medicineId, bilingual API fields, chamber queue, share/metrics honesty |
| 2026-12-05 | SMS/WA notify gateway (dry-run ready), chamber pad branding, encrypted SQLite local store |
| 2026-12-05 | Bilingual pad, chamber switcher, share modal+QR, Phase D metrics |
| 2026-12-05 | Phase C keyboard path, patient/queue overlays, shortcut help; audit fixes for templates CDSS and API session |
| 2026-12-05 | Patient PDF download + pharmacy verify-code copy on share/pharmacy panels |
| 2026-12-05 | Phase B: syndrome templates, complaint/diagnosis autocomplete, partial re-Rx |
| 2026-12-05 | Phase A doctor workbench speed UI: favorites, chronic chips, last-used dosing, advice/follow-up chips, inline CDSS, next patient |
| 2026-12-05 | PadRender workbench print + clinic-day acceptance script |
| 2026-12-05 | Doctor JWT shared Postgres prescribe path; admin Rx dashboard |
| 2026-12-01 | Link official Phase 1 one-month skeleton delivery plan PDF in handbook |
| 2026-11-26 | Add ENTRY_POINTS.md Mermaid diagrams for role workflows |
| 2026-11-26 | BMDC naming; bn docs; medicine-cache and allergy ownership notes |
| 2026-11-26 | Native Postgres default; Docker optional; DGDA auto-import TODO |
| 2026-11-25 | Remove unused vendor kits and generated duplicates |
| 2026-11-25 | Document Git branching and panel slices |
| 2026-11-26 | Default runtime = native Postgres (no Docker required); TODO(dgda-auto-import) tagged |
| 2026-11-25 | Docker stack available as optional path; fixed API seed/entrypoint for Nest dist/src/main.js |
| 2026-11-24 | Desktop packages Admin/Assistant/Patient/Pharmacy panels via Panels menu + extraResources |
| 2026-11-24 | Online/offline sync engine: localStorage outbox, health probe, POST /sync/push, live sync chip |
| 2026-11-24 | NestJS PostgreSQL API, multi-role panels, Super Admin medicine ranking, Docker LB + k6 harness |
| 2026-11-24 | Initial developer handbook + sync script + Cursor rule |
<!-- AUTO:CHANGELOG:END -->

Append a row (or let the sync script prepend one with `--note "..."`) for each meaningful implementation.

---

## 14. Recommended next engineering steps

### Deferred (human / ops — do later together)

Full list: [`DEFERRED_FEATURES.md`](./DEFERRED_FEATURES.md).

1. **Clinic-day acceptance:** run UI acceptance with a non-tech reviewer using [`DEMO_CLINIC_DAY.md`](./DEMO_CLINIC_DAY.md); tick the checklist. *(Kawsar + another person; agents remind, do not block.)*
2. **Live notify:** buy SMS/WhatsApp credit → set `NOTIFY_SMS_PROVIDER` / Twilio·MSG91 / Meta keys → flip `AUTH_OTP_MODE=live`.

### Partner / registry (when available)

3. **`BMDC_VERIFY_URL`:** optional external BM&DC registry. Today login checks format + “number on file” in Postgres (`BMDC_VERIFY_MODE=format`). Pointing `BMDC_VERIFY_MODE=external` + `BMDC_VERIFY_URL` at a partner API lets Clinical OS ask the real council registry whether a registration is active/valid — needed before trusting doctors beyond your own seed/onboarding data. Leave unset until a registry partner exists.

### Next engineering (optional after acceptance)

4. **DGDA auto-import** — scheduled/admin-triggered medicines upsert + offline pack refresh (preserve ranking).
5. **Per-doctor / discipline favorites** — replace global demo medicine cache.

### Done

6. ~~OTP + BMDC foundation, sync pull/LWW, React doctor Electron default, auto-update, conflicts, PgBouncer, library/helper/3D, staff↔chamber, ops summary~~ — see §9 / changelog.

---

<!-- AUTO:SNAPSHOT:START -->
_Generated snapshot — regenerated by `scripts/sync-developer-doc.py`._

- Snapshot time (UTC): `2026-12-30T06:18:40Z`
- Desktop package name/version: `clinical-os-desktop@0.1.1`
- Electron: `^33.2.1`
- TypeScript: `^5.7.2`
- electron-builder: `^25.1.8`
- Node engines: `>=20`
- DGDA drug rows (from meta.count): `49826`
- IPC channels: "clinical-os:app-info", "clinical-os:data-path", "clinical-os:print", "clinical-os:save-pdf", "clinical-os:print-root", "clinical-os:read-print-asset", "clinical-os:sync-status", "clinical-os:report-sync-status", "clinical-os:open-external", "clinical-os:local-db-get", "clinical-os:local-db-set", "clinical-os:local-db-delete", "clinical-os:local-db-get-outbox", "clinical-os:local-db-set-outbox", "clinical-os:local-db-info", "clinical-os:session-token-get", "clinical-os:session-token-set", "clinical-os:update-status", "clinical-os:update-check", "clinical-os:dictate-once", "clinical-os:dictate-stop", "clinical-os:dictate-status", "clinical-os:local-ai-status", "clinical-os:local-llm-ask"
- Offline dirs (created at runtime): `%APPDATA%/clinical-os-desktop/clinical-os/{db,cache,outbox}`
- Active clinical store today: `localStorage` key `clinicalos.demo.v1`
- Desktop package.json present: `True`
<!-- AUTO:SNAPSHOT:END -->
