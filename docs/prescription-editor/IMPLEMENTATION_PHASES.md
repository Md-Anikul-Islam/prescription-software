# Prescription editor: implementation phases

**Branch:** `feat/prescription-editor` (work branches off it as `feat/prescription-editor-<task-id>`, merged back by PR)
**Spec:** [`FEATURE_PLAN.md`](./FEATURE_PLAN.md) (section numbers below, e.g. §5.6, point there)
**Primary design:** [`PRIMARY_DESIGN_v4.pdf`](./PRIMARY_DESIGN_v4.pdf)
**Commits:** Conventional Commits with scopes `api`, `web-doctor`, `web-admin`, `web-assistant`, `db` (see [`../BRANCHING.md`](../BRANCHING.md)).

---

## 1. Capacity and the honest picture

| | |
|---|---|
| Working days left | Dec 17–31, excluding Fri/Sat and the Dec 25 holiday: **11 days** |
| People | 3 (Dev A, Dev B, Dev C) |
| Capacity | **about 33 dev-days** |
| Full plan (all tasks below) | **about 55 dev-days** |

The full feature does not fit by Dec 31. The tasks are therefore split into two tiers:

- **Tier 1, by Dec 31 (about 35.5 dev-days):** the new editor for all nine sections with List and Groups, seeded presets, offline catalogue and search, save + preview + print through the current pad layout, and the follow-up appointment record.
- **Tier 2, January (about 19 dev-days plus anything cut from Tier 1, target Jan 15):** admin screens for presets and scores, chamber print profiles, dose rules and alternatives depth, assistant follow-up list, migration of old data.

Tier 1 has **no buffer**. If it slips, cut in this order: T1 tasks marked **(cut 1)**, then **(cut 2)**. Until the admin screens land in Tier 2, platform presets are managed with CSV files plus the import script (task C-01).

### Roles

| Dev | Owns |
|---|---|
| **Dev A** | API, database, seed pipeline, later admin |
| **Dev B** | Editor UI (pad, panel, List/Groups, non-medicine sections) |
| **Dev C** | Offline layer (IndexedDB, search worker), Rx editor, print |

---

## 2. Calendar (Tier 1)

| Days | Dev A | Dev B | Dev C |
|---|---|---|---|
| Thu 17 | F-02, F-03 | F-01, E-01 | O-01, O-02 |
| Sun 20 – Mon 21 | C-01, C-02 | E-02, E-03 | O-02, O-03 |
| Tue 22 – Wed 23 | C-03, C-04 | E-03, E-04 | O-03, O-04, O-05 |
| Thu 24 | C-05 | E-05, E-06 | E-11 |
| Sun 27 – Mon 28 | C-05, A-01 | E-07, E-08 | E-11, E-12 |
| Tue 29 | integration, bug fixes | E-09, E-10 | P-01, P-02 |
| Wed 30 | H-01 (shared) | H-01 | P-02, H-01 |
| Thu 31 | Delivery: H-02 acceptance run, fixes only | | |

Dependencies that block others: **F-02 (content types) and F-03 (migration) on day 1**, and **C-02 (catalogue endpoints) by Dec 21**, so the offline layer can switch from fixtures to the real API.

---

## 3. Tier 1 tasks (Dec 17–31)

### Phase 0: Foundations

| ID | Task | Owner | Est. | Depends | Done when |
|---|---|---|---|---|---|
| F-01 | Freeze v4 as the primary design. Write the **section registry** spec (key, title, shortcut, catalogue, sub-types, fields per section) as a TS file in `apps/web-doctor/src/editor/sections.ts`. | B | 0.5 | — | Registry covers all 9 sections in §4–§5. Reviewed by A and C. |
| F-02 | `RxContentV2` types (§11.2) and `toLegacy(content)` that fills `chiefComplaint`, `diagnosis`, `advice`, `adviceBn`, `followUpDate`, `MedicationLine[]`. Same file copied to the API and web (no shared package yet). | A | 1 | — | Unit tests for `toLegacy` with every section filled and empty. |
| F-03 | Prisma migration: `ClinicalTerm`, `PresetGroup`, `DoctorMedicineDefault`, `DoctorUsage`, `Appointment`; `Prescription.content`, `schemaVersion`, `printedAt`; `User.extraSpecialties`, `User.editorPrefs` (§11.1). `GenericDoseRule`, `SpecialtyScore` and `PrintProfile` tables go in now too, but are only used in Tier 2. | A | 1 | — | `prisma migrate dev` runs on a fresh DB and on a copy of the demo DB. Seed still runs. |
| F-04 | Get answers to the decisions in FEATURE_PLAN §13 (especially #4 specialties, #5 clinical reviewer, #7 client scope). | Lead | 0.5 | — | Answers written into §13. |

### Phase 1: Catalogue backend and seed

| ID | Task | Owner | Est. | Depends | Done when |
|---|---|---|---|---|---|
| C-01 | **Seed pipeline.** CSV formats for terms and groups. Script `scripts/import-presets.ts` (upsert by natural key, `--dry-run`). Convert `rxTemplates.ts` (`RX_TEMPLATES`, `ADVICE_PAIRS`, `FOLLOWUP_CHIPS`), `specialtyModules.ts` and a starter list per section into CSV for General + the specialties chosen in F-04. | A (+ clinical reviewer) | 1.5 | F-03 | Every section has at least 30 terms and 3 groups for General. Importing twice changes nothing. |
| C-02 | **Catalogue endpoints:** `GET /catalog/manifest`, `/catalog/medicines`, `/catalog/terms`, `/catalog/groups`, `/catalog/usage` with `since` + `cursor` paging, gzip, tombstones, filtered by the doctor's specialties + own items (§8.3, §12). | A | 2 | F-03 | Full medicine pull for 50k rows finishes in under 10 s on a local DB. A second pull with `since` returns only changes. |
| C-03 | **Doctor-owned data:** `POST/PATCH/DELETE /doctors/me/terms`, `/doctors/me/groups`; `PUT /doctors/me/medicine-defaults`; `GET/PUT /doctors/me/editor-prefs`. All idempotent on client op id (for the outbox). | A | 1 | F-03 | Endpoints covered by e2e tests with the DOCTOR role, and rejected for other roles. |
| C-04 | **Usage:** `POST /usage/batch` (idempotent), score update with half-life decay (§7.2), weights read from `OrgSetting ranking.v1`. **(cut 2: keep only use count + last used)** | A | 0.5 | F-03 | A replayed batch doesn't double count. Score decays as expected in a unit test. |
| C-05 | **Save v2:** `POST/PATCH /prescriptions` accepts `RxContentV2`, writes `content`, legacy fields via `toLegacy`, `MedicationLine`s, `LabObservation` for numeric reports, `printedAt` on save+print. Existing clients that send v1 bodies keep working. | A | 2 | F-02, F-03 | A v2 prescription shows correctly in the pharmacy verify and patient share screens. A v1 save still works. |
| A-01 | **Follow-up appointment:** upsert `Appointment` on save when follow-up is set, move it on date change, cancel when removed; `GET /appointments?chamberId&date`. **(cut 1)** | A | 1 | C-05 | Saving the same Rx three times leaves one appointment. Removing the follow-up cancels it. |

### Phase 2: Offline layer (IndexedDB)

| ID | Task | Owner | Est. | Depends | Done when |
|---|---|---|---|---|---|
| O-01 | Add **Dexie** to `apps/web-doctor`. DB `clinicalos` with the stores in §8.2, versioned schema, `navigator.storage.persist()`. Fallback flag when IndexedDB is unavailable. | C | 0.5 | — | DB opens in Chrome, Edge and the Electron desktop shell. Private mode falls back without errors. |
| O-02 | **Catalogue sync service:** first load with a progress bar, delta refresh (login, every 6 h, back online), tombstones, a meta store. Fixtures until C-02 lands. | C | 1.5 | O-01, C-02 | First load of 50k medicines + presets on a throttled "Fast 3G" profile completes and resumes after a disconnect. |
| O-03 | **Search worker:** prefix token index over medicines and terms, match tiers + ranking (§7.3), Bangla tokens, under 30 ms per keystroke for 50k medicines. Server search fallback before the pack is ready. | C | 1.5 | O-01 | A benchmark script shows p95 under 30 ms on a mid-range laptop. Results match the §7.3 order in unit tests. |
| O-04 | **Outbox op types** in `sync/engine.ts`: `usage.bump`, `term.upsert`, `group.upsert/delete`, `default.upsert`, `editorPrefs.put`, `rx.save.v2`. Local apply first, then push. | C | 0.5 | C-03, C-04 | Offline: create a group, use items, save an Rx. Back online: everything appears on the server once. |
| O-05 | **Draft autosave** to the `drafts` store (500 ms debounce), restore on reopen, clear on save. **(cut 1)** | C | 0.5 | O-01 | Reloading the page mid-prescription restores every section. |

### Phase 3: Editor UI

| ID | Task | Owner | Est. | Depends | Done when |
|---|---|---|---|---|---|
| E-01 | **Pad view** from the registry: two columns default, one-column option, Layout drawer (show/hide, left/right, up/down, reset), saved via editor prefs. Lines print-like; click opens the editor at that item (§3.1). | B | 1 | F-01 | Matches the primary design PDF at 1366 and 1920 px wide. Layout survives reload. |
| E-02 | **Editor panel shell:** side placement over the other column, List/Groups tabs with counts, tab memory, footer (count, Copy from last visit, Save list as group, Done), keyboard (Alt+1…9, Alt+L, Alt+G, Esc), focus management, ARIA tabs (§3.2). | B | 1.5 | E-01 | Usable with the keyboard alone. Axe check shows no serious issues. |
| E-03 | **Generic List tab** (§3.3): combobox, suggestions from the search worker, no-guess Enter, "Add as new" → doctor term, item rows with Note / move / remove, duplicate check. | B | 2 | E-02, O-03 | Works for any section that has only label + note. Free text shows up as a suggestion after reload. |
| E-04 | **Groups tab** (§3.4): search, owner filter, preview with ticks, Add selected / Replace, delete own, **Save list as group**, usage bump on apply. | B | 1.5 | E-02, O-04 | Creating a group offline syncs later. Applying a group adds only the ticked items. |
| E-05 | **Chief complaint, Diagnosis, Treatment plan** fields: duration + unit, side, status, ICD code (§5.1, §5.2, §5.5). | B | 0.5 | E-03 | Pad and print text match §5. |
| E-06 | **History** with sub-type chips and per-sub-type fields (§5.3). **(cut 2: Medical, Drug, Family, Other first; Surgical, Personal, Investigation as label + note)** | B | 1 | E-03 | Each sub-type saves and prints under its own label. |
| E-07 | **On examination:** vitals grid (configurable list, BMI, flags, prefill from `QueueItem.vitalsJson`), findings with value chips, finding groups (§5.4). | B | 1 | E-03 | Assistant vitals appear without retyping. A normal-exam group fills all findings. |
| E-08 | **Investigation:** advised/report, date, result, unit, range, H/L/N flag letters, last result, **Move to history** (§5.8). | B | 1 | E-03, E-06 | Moving keeps date/result and shows under History → Investigation. |
| E-09 | **Advice:** bilingual terms, BN/EN/Banglish search, mic button reusing `DictationMic` (§5.7). | B | 0.5 | E-03 | Dictated Bangla adds a matching advice item or free text. |
| E-10 | **Follow-up:** pre-text multi-select, day chips, date picker, computed date, Bangla pad line (§5.9). | B | 0.5 | E-02 | The pad line matches §5.9 for chips and picked dates. |
| E-11 | **Rx search:** grouped by generic, rows show brand/form/strength/company, usual brand first, allergy marker, frequent chips, no-guess Enter (§5.6). | C | 1.5 | E-02, O-03 | Typing "omep" shows Omeprazole brands grouped. Enter with several matches adds nothing. |
| E-12 | **Rx line editor:** medicine type switch (same generic in the new form), dose slots with unit, when, duration, note, default resolution order, Save as my brand/generic dose, Check dose marker, allergy (blocks) and same-generic (amber) alerts, medicine groups with Advice/Follow-up extras (§5.6). | C | 2 | E-11, C-03 | Each default source is shown correctly. An allergy blocks save until removed or overridden. |

**Status 2026-12-16 (branch `feat/prescription-editor-e02`):** a first working pass of E-03, E-05 to E-12 and P-02, enough to write, save, print and send a prescription from `/rx-editor`:

- **Patient:** a top bar with a patient drawer (today's serial, search, register with serial).
- **Sections:** each one has a "+" button and an add box.
  - Quick picks come from local common lists plus the doctor's recent terms, not the term catalogue (O-03 still owed).
  - Medicine search uses `/medicines/search`, re-ranked on the client.
  - The dose last used for a medicine is remembered in localStorage, not in `DoctorMedicineDefault`.
- **Bottom bar:**
  - Print preview with the default print profile (P-01 not needed for this path).
  - Save & Print through `POST /prescriptions/sign`, which now also takes `content`. The `Prescription.content` and `schemaVersion` columns from F-03 are in.
  - Send SMS through `/share`.
  - Templates of the whole content, kept per doctor in localStorage.
- **Still open:** Groups tab (E-04), term catalogue and search worker, drafts (C-05 PATCH), allergy checks, dictation in Advice.

**Status 2026-12-16 (branch `feat/prescription-editor-c02`): presets and local catalogue.** This is a first pass of F-03 (terms and groups only), C-01, C-02, M-01, M-02 and O-01 to O-03:

- **Data:** the `clinical_terms` and `preset_groups` tables were added in migration `20261216200000_clinical_presets`.
  - Each term has a score from 0 to 100 and can be hidden.
  - The merge key is section + specialty + normalised label.
- **Import:** `POST /admin/presets/import` merges JSON preset files.
  - It works from folder paths (`preset/<specialty>/<section folder>/…json`, `advice_groups.json`, and sheet lists) or from one file with a specialty and section chosen.
  - It adds new names. It keeps existing scores unless "overwrite" is set, and it never deletes.
  - It has a dry run, and every import is audited.
- **Admin:** the web-admin "Clinical presets" page has:
  - section counts;
  - upload of one file or a whole folder, with a preview;
  - a term table with filters, inline score/name editing, hide/show, bulk score, and add term;
  - an Advice sets tab.
- **Doctor:** `GET /catalog/manifest`, `/catalog/terms` and `/catalog/medicines` send full gzipped packs with an ETag.
  - The doctor app stores them in IndexedDB (`clinicalos-catalog`, plain IndexedDB with no Dexie) when the doctor logs in, refreshes them every 6 h and when the browser comes back online, and searches them in memory.
  - Every section shows the 25 top chips while empty and up to 50 matches while typing. The doctor's own specialty comes first, then general lists, then other specialties, each ordered by score.
  - Medicines have their own IndexedDB database, `clinicalos-medicines`, with one row per medicine (indexed by brand and generic), a `usage` store and a `meta` store. A medicine's score is the admin boost plus 10 for each time this doctor prescribed it (capped at 100). Search ranks by match, then score. An empty box shows the doctor's most-used and boosted medicines (25), then 25 common generics.
- **Not done yet:** delta sync and tombstones (the full pack is downloaded again whenever anything changes), per-doctor usage scores (C-04), doctor-owned terms (C-03), and pharma binds in local medicine search.

**Status 2026-12-17 (branch `feat/prescription-editor-groups`): foundations, groups and templates.** It covers F-02, the delta-sync part of O-02/C-02, the groups part of C-03 and O-04, E-04, and the seed part of C-01:

- **Seed (C-01).** `npm run presets:format -- <raw folder>` (in `apps/api`) turns the raw preset folders (`preset_data/s3_prod/preset`, `preset_data/local/preset`) into `prisma/presets/<specialty>.json`: 41 specialties, 32,007 terms, 16 advice groups, 1.7 MB.
  - The timestamped files in a section folder add to each other (older files hold about 6,600 labels the newest ones don't), so every version is merged and each label keeps its highest score.
  - `prisma db seed` loads the dataset only when it changed (a hash in `org_settings` under `presets.seed`), and only inserts. Admin edits, renames and hides are never undone.
  - More presets later: Clinical presets → Import in the platform admin, which also accepts the cleaned pack files.
- **F-02.** `apps/api/src/prescriptions/content.ts` has `parseContentV2` (checks the shape and returns a clean copy) and `toLegacy`. Both `/prescriptions/sign` and the offline `prescription.sign` op use them.
- **Delta sync.** `rev` on medicines, clinical terms and preset groups (migration `20261217090000_catalog_rev_doctor_groups`), and `/catalog/changes`. The doctor app applies deltas to IndexedDB and downloads a full pack only the first time or on `reset`.
- **Groups and templates (E-04, C-03 groups).** One model, `DoctorGroup`: a section group (`section` = cc … fu) or a whole-prescription template (`section` = `all`), with `content` a partial `RxContentV2`.
  - Saved locally first (IndexedDB `clinicalos-doctor-<id>`), pushed through the sync outbox, and pulled as a delta.
  - Every section panel has two tabs, the section and "<section> groups" (Alt+L / Alt+G). The Groups tab has save-as-group, search, own and preset groups, a preview with ticks, Add or Replace (only that section), rename and delete.
  - My templates uses the same cards, with Add to prescription or Replace prescription (this visit's vitals and report values stay).
  - The last group or template applied can be undone from the bottom bar while nothing else has changed.
  - Templates kept in localStorage are moved into groups once.
- **Doctor's own data (rest of C-03, C-04).** One model, `DoctorItem` (migration `20261217120000_doctor_items`), keyed by doctor, `kind` and `key`:
  - `term`: terms the doctor typed, per section.
  - `dose`: usual doses, by brand (`b:`) and by generic (`g:`).
  - `med`: medicines used.
  - `prefs`: editor prefs.

  Each item carries `useCount` and `lastUsedAt`. The app ranks by use with a 60-day half-life. Writes go through the sync outbox (`doctorItem.put`, `.delete`, `.used`; a use is counted once per op), and `GET /doctors/me/items?since` pulls them. What was kept in localStorage moves over once.
- **Safety checks.** The Rx panel shows the clinic's CDSS alerts (`lib/cdss.ts`): allergy, duplicate ingredient, interactions, pregnancy and lactation, kidney and liver.
  - A red alert blocks saving until the medicine is removed, or given with a reason. The reason is kept on the line (`allergyOverride`) in the saved prescription.
  - Amber alerts are asked about once at save. The bottom bar shows the number of red alerts.
- **Drafts (O-05).** What is written is kept per patient in IndexedDB (store `drafts`, DB version 3), 800 ms after the last change.
  - Opening the patient again offers Restore or Discard.
  - Switching to another patient keeps the first one's draft.
  - Saving, or New prescription, removes the draft.
  - Drafts older than 14 days are dropped.
  - Drafts stay on the computer: server drafts (C-05 PATCH) are not built.
- **Dictation in Advice (E-09).** A mic in the Advice panel (Bangla by default; Shift+click switches language). What is heard lands in a box to correct, then each sentence becomes an advice line.
- **Follow-up appointment (A-01).** `Appointment` (migration `20261217150000_appointments`), one per doctor, patient and visit day (Bangladesh time).
  - Signing with a follow-up date books it; signing the same visit again moves it, and without a date cancels it.
  - The patient's next visit marks the earlier one done.
  - Both `/prescriptions/sign` and the offline `prescription.sign` op do this. A failure there never fails the prescription.
  - `GET /appointments?date` or `?from&to` (at most 62 days): a doctor sees their own, an assistant sees their chamber's.
  - The save message says "Follow-up booked for …".
  - There is no appointments screen yet.
- **Tests.**
  - `apps/api`: `npm test`, 32 tests (content, toLegacy, preset packs, group rules, item rules, follow-up dates).
  - `apps/web-doctor`: `npm test`, 21 tests (apply/pick/replace, deltas, item ranking and merge).
  - Both use `node:test`, with no new dependency. They need Node 22 locally (CI checks build only).
  - Checked on a throwaway Postgres over HTTP: item ops (replay, stale edit, tombstone) and follow-up book, move, cancel, rebook and done, including through the offline op.
- **Still open:** server drafts (C-05 PATCH), an appointments screen, and H-01/H-02. The new screens have not been tried in a browser yet.

**Status 2026-12-21 (branch `feat/specialty-editors`): special editors for dental, ENT, orthopaedic and gynae doctors.** They follow DigitalRx (`new-print`) and are picked from the free-text `User.specialty` (`sections/specialties/doctorSpecialty.ts`). Other doctors see no change.

- **Dental:** a tooth chart (1–8 and A–E per quadrant) on complaints, findings, investigations, diagnoses and plan items. It is stored as `teeth: ["UR6"]`, reads "(UR6 LL7)" in text, and is drawn as the quadrant cross on the pad and in print profiles. Plan items also get a date.
- **ENT:** a third O/E tab (Alt+E) with larynx, eardrum, tonsils, septum and thyroid: a note each, and line diagrams that print under O/E. Side on investigations and diagnoses.
- **Orthopaedics:** side on investigations and diagnoses, a Physiotherapy list in Treatment plan with how long, and the plan date, next plan and next date.
- **Gynae:** an O/E tab, and a "Gynae & obstetric" chip in History. The EDD is shown only when the doctor asks for it, from the LMP or the USG report.
- **Forms** are declared as data (`specialties/forms/`) and stored in `content.specialty["ent-exam" | "gyne-exam" | "gyne-history"]`. A new specialty adds one form file and lists it in `forms/index.ts`.
- **One patient's data stays with the patient:** groups and templates never keep teeth, plan dates or these forms (client and server). "Repeat last visit" drops the examination forms and keeps the gynae history.
- **History and O/E for every doctor (2026-12-22), as in DigitalRx general examination and D/H, I/H:**
  - History → Drug searches the medicine catalogue (API first, local catalogue offline) and writes "Tab. Metformin 500 mg, 1+0+1, 6 m, stopped". The schedule chips also take a value of the doctor's own. The generic and medicine id are kept in `fields` but are not printed.
  - History → Investigation searches the Investigation tests.
  - Moving between sections: Investigation has a "Move to history" bar. Tick tests (all start ticked) and they move to History → Investigation with their result, unit, date and flag. History → Drug has a "Copy to Rx" bar. Tick medicines (those still taken start ticked) and they are copied to Rx as the same medicine, with a 1+0+1 schedule as the dose. A medicine already in Rx is not added twice. Neither bar shows while a group is being built.
  - Each history tab has its own presets and built-in list. The tabs are Medical, Surgical, Drug, Allergy (new sub-type, client and server), Family, Personal, Investigation and Other. The DigitalRx history presets carry no type, so the catalogue reads them as Medical and drops their "Notes" placeholder. Medical has Absent ("DM: absent"), surgical has a hospital field, and personal has an amount field.
  - O/E has a calculator row: BSA, BMR (Mifflin–St Jeor), TDEE by activity, ideal body weight, MAP and eGFR (creatinine typed). They use the vitals and the patient's age and sex. A result is added as a finding with `termId: "calc:<id>[:<input>]"` and is worked out again when the vitals change, so no schema change is needed.
- **Ten more specialties (2026-12-24):** breast, eye, oncology, cardiology, diabetes, endocrine, paediatrics, rheumatology, vascular and surgery. Each has an exam form in O/E, and all but rheumatology, vascular and surgery have a history chip.
  - These forms show headings that open one at a time; a closed heading shows the line it prints. The eye exam, foot check, pulses and limb are right / left tables. ENT and gynae keep every heading open.
  - A doctor can have several forms: breast exam also for gynae and surgery, diabetes forms also for endocrine doctors.
  - Results: target height, ASDAS (CRP under 2 mg/L counts as 2) and carboplatin (Calvert with Cockcroft-Gault, clearance capped at 125 mL/min, adults only). The carboplatin dose is added only on click, follows the weight and age, and is removed when an input is missing.
  - **Oncology, compared again with DigitalRx `new-print`:** Treatment plan has an "Oncology treatment" tab (chemotherapy, immunotherapy, targeted and hormonal therapy with catalogue medicines, dose, schedule, cycle and dates; radiotherapy; surgery). It prints under its own heading above Advice. Diagnosis has a "Cancer staging" tab (TNM, AJCC, FIGO, PSA and Gleason; the doctor chooses the stage). The history has histopathology reports and therapy dates.
  - Treatment medicines go through the allergy, interaction and duplicate checks. A serious alert about one medicine (allergy, pregnancy, kidney) blocks saving until the doctor gives a reason, kept in the form. One about a pair of medicines is asked about at save. "Repeat last visit" keeps the medicines and doses, and drops the reason, cycle, dates, radiotherapy and surgery.
  - A new form is also listed in the API (`PATIENT_FORMS` in `doctor-groups/group-input.ts`), so groups never keep it.
- **Dose calculation and missing fields (2026-12-26),** after comparing with other prescription software:
  - Chemotherapy has a regimen name, cycle and day. A dose typed as mg/m2 or mg/kg is worked out from this visit's height and weight (Mosteller BSA, rounded to two decimals), with a percentage to give and its reason. "Use" prints the mg; it is never applied by itself. A used dose follows the vitals, and is removed when it can no longer be worked out. "Repeat last visit" keeps the regimen and the reduction, and drops the mg, cycle and day. Vincristine over 2 mg shows a caution.
  - The medicine ☰ menu has a child dose calculator for patients under 12 (mg/kg per dose, mL from the strength), now inside its **Dose guide** tab. A child's mL or mg dose is not remembered as the doctor's usual dose.
  - The calculators that only the old workbench had: GCS in the O/E row, QTc and CHA2DS2-VASc in the cardiology exam, APGAR in the child exam.
  - Breast: BI-RADS in the breast exam; ER, PR, HER2 and Ki-67 in Cancer staging, now also for breast surgeons. Eye: cup:disc ratio, corneal thickness and target IOP.
- **Pictures in On examination (2026-12-28, branch `feat/clinical-diagrams`):** a Pictures tab for every doctor, with 35 pictures. The doctor's own specialty comes first, the rest are under "More pictures", and a search box finds any of them by title or common words ("heart", "CAG").
  - 27 are new, drawn for this app as SVG line art in `specialties/pictures/drawings.ts` (none is taken from DigitalRx): coronary arteries, aorta and bypass grafts, chest and lungs, chest and abdomen, digestive system, large bowel, rectum, anal canal, fundus, body front and back, arteries of the body, uterus and ovaries, kidneys to bladder, spine, shoulders, knees, hands, feet, pregnancy (head down, breech, transverse), cervix, front of the eye, brain, dermatomes, soles of the feet, and face. The other 8 are those of the ENT, breast, surgical and arterial forms, which keep their own fields.
  - Each picture has a note and up to six numbered marks: tap a place, write what is there. DigitalRx prints a fixed picture only.
  - Stored in `content.specialty["exam-pictures"]`: `<id>`, `<id>Note`, and `<id>Mark1`…`6` as "x,y,text" with the place in percent. There is no schema change; the API now takes 300 fields a form (`MAX_SHEET_KEYS`). Add a picture to `PICTURES` (`pictures/pictures.ts`); its id is saved, so never rename it. Neurology, urology, chest, gastro and skin doctors are matched by the words on their profile (`BY_WORDS`).
  - The pad shows every picture that will print, with its marks, under the examination lines (`pictures/PadPictures.tsx`); a click opens it. Pad and print share one list, `figures()` in `forms/index.ts`.
  - Pictures shrink (to 55% at most) when that keeps the prescription on one page (`print-profiles/fit.ts`). Otherwise they keep their size and it takes more pages.
  - A print profile prints the picture with its marks, note and list. Readers without pictures (patient page, classic pad) get the same in words. Like the other examination forms, pictures are not in groups or "Repeat last visit".
- **Not done yet:** saved chemotherapy regimens, growth charts, the EPI vaccine schedule, trend graphs, the stage worked out from T, N and M, and the DMARD and vaccination charts. The option lists need a clinical review. The classic pad prints teeth as text and has no diagrams.

### Phase 4: Save, preview, print (Tier 1 part)

| ID | Task | Owner | Est. | Depends | Done when |
|---|---|---|---|---|---|
| P-01 | **Renderer v2:** `padPrint.buildPayload` reads `RxContentV2` and the current `PadLayoutV1` (Bangla/English sig, generic print toggle, sections in pad order). The preview and print use this single function. | C | 1.5 | F-02 | Printed A5 and A4 pads match the preview pixel for pixel (checked visually on 3 sample prescriptions). |
| P-02 | **Save and print flow:** header actions (§9.1), validation (allergy, unconfirmed doses), full-screen preview, Save as draft, Save whole Rx as template. | C | 1 | P-01, C-05, E-12 | Save and print from an empty pad to paper in under 60 s for a template patient. |

### Phase 5: Hardening (Dec 30–31)

| ID | Task | Owner | Est. | Depends | Done when |
|---|---|---|---|---|---|
| H-01 | **Integration + test pass:** unit tests (`toLegacy`, ranking, usage replay), an offline script (pull the network mid-visit, save, reconnect), a 1366×768 check, bug fixes. | All | 1 each | All T1 | No open blocker bugs. Offline script passes. |
| H-02 | **Clinic-day acceptance:** run the acceptance checklist in [`../PHASE1_ONE_MONTH_DELIVERY_PLAN.md`](../PHASE1_ONE_MONTH_DELIVERY_PLAN.md) plus: every section adds from List and Groups, offline search, save + preview + print, the follow-up appointment exists. | Lead | 0.5 | H-01 | Signed off for the Dec 31 delivery. |

**Tier 1 total:** F 3 + C 8 + O 4.5 + E 14 + P 2.5 + H 3.5 = **35.5 dev-days.** That is about 2.5 over capacity, so the **(cut 1)** items (A-01, O-05) are the first to move to Tier 2 if Dec 24 looks late.

---

## 4. Tier 2 tasks (January, target Jan 15)

### Platform admin (`apps/web-admin`)

| ID | Task | Owner | Est. | Done when |
|---|---|---|---|---|
| M-01 | Admin API: CRUD `/admin/terms`, `/admin/groups`, `/admin/dose-rules`; CSV import/export; audit log; catalogue version bump on change. | A | 2 | A change appears on a doctor's machine at the next delta sync. |
| M-02 | **Presets → Terms** screen: per-section table, filters (specialty, sub-type, active), editor form (EN/BN, synonyms, code, value options, unit/range, sided, specialties, score). | A | 1.5 | An admin can build a specialty pack without CSV. |
| M-03 | **Presets → Groups** screen: per section + whole-Rx templates, pick items/medicines, order, extras, specialties. | A | 1.5 | A medicine group with extras created by the admin works in the doctor's Groups tab. |
| M-04 | **Dose rules** screen and `GenericDoseRule` data for the top 300 generics. | A + reviewer | 1 | Dose hints show for the 300 most-prescribed generics. |
| M-05 | **Scores:** `SpecialtyScore` editing, per-doctor view (top items per section) with pin / boost / lower / reset (`DoctorUsage.adminAdjust`, `pinned`). | A | 2 | An admin boost for a doctor changes that doctor's suggestion order after sync. |
| M-06 | **Settings:** follow-up day list, vitals field list, ranking weights (`OrgSetting`). | A | 0.5 | Changes reach doctors without a release. |

### Rx depth

| ID | Task | Owner | Est. | Done when |
|---|---|---|---|---|
| R-01 | Dose suggestion panel: adult/child (mg/kg → ml by brand concentration and weight), kidney (creatinine), pregnancy; Use standard dose (§5.6). **Code done 2026-12-27:** hint line under the medicine and **Dose guide** tab, from the admin dose rules (`medicine/doseGuide.ts`, `catalog/doseRules.ts`). No dose is seeded: the clinical reviewer still has to enter the rules (M-04). Not built: filling the standard dose by itself when a medicine is picked. | C | 1.5 | A child dose for a syrup is computed from weight. |
| R-02 | Alternatives: same generic + form + strength, A–Z or price, Switch keeps dose, Set as usual. | C | 1 | Switching a brand keeps the dose and the "usual" mark moves. |
| R-03 | Doctor favourites/hide from suggestions (§7.4). | B | 0.5 | A starred item stays on top. A hidden item only appears when searched. |

### Print profiles

| ID | Task | Owner | Est. | Done when |
|---|---|---|---|---|
| P-03 | `PrintProfile` API + `PrintProfileV2` type; migrate `User.padLayout` into one default profile per doctor-chamber. | A | 1 | Every existing doctor prints exactly as before after migration. |
| P-04 | Profile editor (replaces `PageSettingPage`): paper/margins, letterhead mode with mm offsets, header/footer slots, patient strip fields, body sections and columns, Rx options, live preview (§9.3). | C | 2.5 | A doctor with pre-printed pads can align the print within 1 mm. |
| P-05 | Chamber switch picks that chamber's default profile. Preview allows choosing another profile. | C | 0.5 | Two chambers print two different headers. |

**Moved forward on 2026-12-16** at the lead's request, built on `feat/prescription-editor-p04` as its own module (`apps/web-doctor/src/print-profiles/`, routes `/print-profiles` and `/print-profiles/:id`), with no dependency on the editor:

- **Done:** `PrintProfile` table and API (`GET/POST /print-profiles`, `GET/PATCH/DELETE /print-profiles/:id`, `POST /print-profiles/:id/default`; DOCTOR and SUPER_ADMIN; 3 MB cap). Five-tab editor with live preview: **Page** (blank page or pre-printed pad, size, orientation, margin, padding, font, profile name), **Header** and **Footer** (1–3 columns, widths in % or mm, a TipTap rich text editor per column with font, size, bold/italic/underline/strike, colour, highlight, alignment, lists, images and insertable fields), **Patient** (choose, rename and order fields, one line or grid), **Body** (one or two columns, a slider for the split, rename/move/hide sections, custom text sections and blank writing space). The workbench's Print uses the chamber's default profile (cached for offline) and falls back to the classic pad when there is none. P-05's chamber switch works because the profile is resolved from the chamber being printed.
- **Second pass, same day (config v3):** every length has a unit (mm, px or %; font sizes pt or px), and stored v2 configs convert on load. The profile list shows each profile as a card with a page thumbnail. **New profile** asks for a name, chamber and starting point (a copy of the chamber's default profile or a starter: A5, A4, pre-printed pad, one column). The Body tab lays the sections out in their two columns with drag and drop, and a tick decides whether a section is in the profile. **Edit** (or clicking the section in the preview) opens the section's drawer: title, column, space after, writing lines when empty, list marker and layout, note placement, and a font, size, style, colour and width for each part (lists: title, item, note; ℞: title, medicine name, generic, schedule, duration, remarks, with remarks on their own line or the instructions in aligned columns, in any order).
- **Section styling (config v5, 2026-12-23):** a section's drawer is one row of tabs (Section, Title, List, Item, Note; ℞: Section, Title, List, Medicine name, Generic name, Instructions; plus Signature, Text or Space where they apply). Each tab holds that part's own settings (include/column/space, title text and rule, marker and gap, note or generic placement, instruction order and widths) above its style. ℞ schedule, duration and remarks always share one row under each medicine, 40 / 20 / 40 % by default, styled together in the Instructions tab. Every part's tab shows all its style options at once: font, Bangla font, size, bold/italic/underline/capitals, alignment, font colour, highlighter colour (behind the text only), width, margin, padding, border per side (line, width, colour), fill and rounded corners. Colours have one-click presets. Every length can be in mm, px, % or in, every font size in pt, px or in (switching unit keeps the size on paper). **Style for all sections** in the Body tab sets the look every section follows; a section stores only what it changes (a dot on the chip), can go back with "Use the style for all sections", and "Make every section follow it" clears those changes. Hovering a chip marks that part in the preview. Rules live in `print-profiles/style.ts` (base → body-wide → section). v4 configs convert on load: each part keeps only what differed from the default, and "line under the title" becomes the title's bottom border.
- **List sections (2026-12-23):** Body → **+ List section** adds the doctor's own section (`kind: "list"`, id `lst-…`) next to **+ Text section**; "+ Space to write" is no longer offered (profiles that have a space section keep it). It has the same tabs as a built-in list (Section, Title, List, Item, Note) and is filled on each prescription: the editor pad shows the list sections of the chamber's default profile (`editor/components/ProfileListCard.tsx`) after the core sections of their column, where the doctor types "Item, note" and presses Enter. Items are saved in `RxContentV2.custom[sectionId]` (`{ label, note? }`, already accepted by the API) and reach print as `rx.custom[sectionId]` lines. The designer's preview shows two sample lines so the style can be set. The section drawer no longer pulls focus to its heading on every change (that stopped typing in the title box).
- **Migration, QR, chamber default (2026-12-27):**
  - **P-03 migration:** `npm run print-profiles:migrate` in `apps/api` (after `npm run build`; add `-- --dry-run` to only list) turns each doctor's saved `User.padLayout` into a default profile, "My page setting", in every chamber where they have no profile. Run it once per server, after `prisma migrate deploy`. It keeps the slots, columns, order, split and patient fields, the chamber's paper and colour; the look is the print profile's, not the classic pad's grey side panel. Running it again never brings back a deleted profile (`org_settings` key `print-profiles.pad-layout.v1`), and `padLayout` stays as it was. Rules: `apps/api/src/print-profiles/pad-layout.ts`.
  - **Fields:** `{{rx.qr}}` (20 mm, the patient's share link, drawn in the app so the link goes to no outside service and it works offline; blank until the prescription is saved) and `{{rx.id}}`.
  - **Chamber default:** a profile with `doctorId` null. Admin → Chambers → Print profile copies one of the chamber's doctors' profiles (`GET /admin/print-profiles?chamberId`, `PUT` and `DELETE /admin/print-profiles/default`). Order when printing: the doctor's own default, the chamber's shared one, the built-in layout. Doctors can copy the shared one, not change it.
  - **Pre-printed pad:** the header and footer height is now exact. Before, text that isn't printed could push the prescription down when it was taller than the space set.
- **Not done yet:** retiring the old `PageSettingPage`. Pre-printed alignment is exact in the PDF, and still needs a check on real paper.
- **Prescriptions of several pages (2026-12-28):** a longer prescription continues on further pages, each with the same header, patient strip and footer, on blank paper and on a pre-printed pad (`print-profiles/pages.ts`, used by print and preview, so they break at the same place).
  - Each column continues in its own place. A page ends between two items: a medicine is never cut from its doses, a title stays with its first item, numbering goes on, and a table repeats its head row.
  - "Page 1 of 2" prints above the footer, at the right, only when there is more than one page. It is outside the footer so that it also prints on a pad.
  - The signature comes once, at the end, and never on a page with nothing before it in its column.
  - Only a part taller than a page by itself (or a header and footer that leave no room) is cut; the preview says so.

### Follow-up and data migration

| ID | Task | Owner | Est. | Done when |
|---|---|---|---|---|
| A-02 | Assistant panel: today's follow-up appointments, and a marker when searching a patient who has one. | B | 1 | Assistants see the day's follow-ups and can queue them in one click. |
| A-03 | Doctor "Follow-ups due" reads `Appointment` (replaces the `lib/followUps.ts` computation). | B | 0.5 | Same list as before, now including appointments created offline. |
| D-01 | Migrate `DoctorMedicinePref` favourites/recents/lastUsed into `DoctorUsage` and `DoctorMedicineDefault`; personal templates from localStorage into doctor groups on first login. | A | 1 | No doctor loses favourites or templates. |
| D-02 | Pilot telemetry: viewport size, time per Rx, rate of accepted vs edited defaults, alert overrides. | C | 1 | A weekly report can be pulled from the server. |

**Tier 2 total:** M 8.5 + R 3 + P 4 + A 1.5 + D 2 = **19 dev-days**, plus whatever Tier 1 work moved here.

---

## 5. Definition of done (every task)

- Code on a `feat/prescription-editor-<task-id>` branch, PR into `feat/prescription-editor`, reviewed by one other dev.
- `npm run build` passes for every touched app (CI checks build only, so run the new unit tests locally).
- New API routes have `@Roles` and are listed in FEATURE_PLAN §12.
- UI: keyboard reachable, visible focus, 24 px minimum targets, text contrast AA.
- Bangla text checked in the browser and in print.
- The "Done when" check above is demonstrated in the PR description (a screenshot or short clip for UI).
