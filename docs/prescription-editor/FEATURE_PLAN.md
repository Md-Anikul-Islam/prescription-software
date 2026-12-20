# Prescription editor: feature plan

**Branch:** `feat/prescription-editor`
**Primary design:** [`PRIMARY_DESIGN_v4.pdf`](./PRIMARY_DESIGN_v4.pdf). The interactive prototype is v4 "Prescription editor — target UI/UX" (owner-only artifact). When this plan and the prototype disagree, this plan wins on behaviour and the prototype wins on look.
**Task breakdown:** [`IMPLEMENTATION_PHASES.md`](./IMPLEMENTATION_PHASES.md)
**Status:** plan only. No code has been written for this feature yet.

---

## 1. What we are building

The doctor writes a prescription on a **two-column pad**. Every section on the pad opens its own **editor** with two tabs:

| Tab | What it does |
|---|---|
| **List** | Search the section's items, pick from suggestions, or type something new. Each added item has its own fields (note, duration, date, result…). |
| **Groups** | Saved groups of items for that section. They work as templates: tick what you need, then **Add selected** or **Replace current list**. |

The suggestions come from presets that the platform admin manages per specialty. Every time a doctor uses an item, that doctor's score for the item goes up, and suggestions are sorted by score. The catalogue (medicines, presets, groups, scores) lives in **IndexedDB** on the doctor's machine. Search and editing therefore still work on a poor connection or with none.

The prescription is saved as structured data. On demand it is previewed, then printed through the **chamber's print profile** (header, footer, patient strip, sections, paper). A follow-up date creates an **appointment** for the patient.

### Goals

1. Prescribing in under 60 seconds for a repeat patient, mostly from the keyboard.
2. Every section works the same way: one editor shell, one List/Groups contract.
3. Works offline. Search never waits for the network.
4. Suggestions get better with use: the doctor's own usage, the specialty presets, and admin tuning.
5. What you preview is exactly what prints.

### Out of scope for this feature

- Digital signature, sign+print, and after-sign WhatsApp/next patient. These are excluded from the Dec 31 client story in [`../CLIENT_DELIVERY_DEC31.md`](../CLIENT_DELIVERY_DEC31.md). "Save and print" in this plan means **save, then print the pad**, with no digital sign.
- A drug-interaction knowledge base. Only the allergy and duplicate-generic checks below are in scope.
- Patient-facing apps.

---

## 2. What already exists and gets reused

| Need | Existing piece | Plan |
|---|---|---|
| Medicine catalogue | `Medicine` model, about 50k DGDA rows (`apps/api/src/medicines/*`, `scripts/import-dgda-medicines.py`) | Keep. Add a delta-sync endpoint for IndexedDB. |
| Platform medicine ranking | `Medicine.boostScore`, `Medicine.searchRank`, `PATCH /medicines/:id/ranking` (Super Admin) | Keep as the platform score for medicines. Add per-specialty scores (§7). |
| Doctor favourites/recents | `DoctorMedicinePref` (favorites, recent, lastUsed) and `lib/prefs.ts` | Migrate into `DoctorUsage` and `DoctorMedicineDefault` (§11). Keep the old table read-only until the migration is done. |
| Rx templates | `lib/rxTemplates.ts` (hard-coded `RX_TEMPLATES`, `ADVICE_PAIRS`, `FOLLOWUP_CHIPS`, `DAY_CHIPS`) and `lib/personalTemplates.ts` (localStorage) | Becomes seed data for platform `PresetGroup`s. Personal templates move to server-side doctor groups. |
| Specialty fields | `lib/specialtyModules.ts` (cardiology, diabetology, gynaecology…), `User.specialty` | `User.specialty` picks the preset pack. Module fields become O/E findings and presets for that specialty. |
| Pad layout | `User.padLayout` (`PadLayoutV1`, `lib/padLayout.ts`, `PageSettingPage.tsx`) | Becomes the first **chamber print profile** for each of the doctor's chambers (§9.3). |
| Print | `lib/padPrint.ts` (`buildPayload`, `renderToHost`, `printPad`) | Keep one render path. Preview and print both call it. |
| Offline outbox | `sync/engine.ts` (localStorage outbox, Electron SQLite) | Reuse the outbox for usage bumps, groups and drafts. The catalogue itself goes into IndexedDB. |
| Voice | `components/DictationMic.tsx`, `lib/voiceDictation.ts`, `lib/localStt.ts` | Reuse for Advice voice-to-text. |
| Vitals | `QueueItem.vitalsJson` (entered by the assistant) | Prefills O/E basic examination. |
| Lab values | `LabObservation` | Investigation reports with a value can also be saved here (§5.8). |
| Admin console | `apps/web-admin/src/main.js` (vanilla JS, about 3.6k lines) | Add the Presets, Groups and Scores screens here, in the same style. |
| Follow-up list | `lib/followUps.ts` (worked out from `Prescription.followUpDate`) | Replaced by real `Appointment` rows (§10). |

---

## 3. The editor: shared behaviour

### 3.1 Pad (working screen)

- Two columns by default. The doctor can switch to one column and move, hide or reorder sections in **Layout**. Rx cannot be hidden. The layout is saved per doctor on the server and cached in IndexedDB.
- Default placement. Left: Chief complaint, History, On examination, Investigation, Diagnosis. Right: Rx, Treatment plan, Advice, Follow-up.
- Each section header shows its title, item count, shortcut (Alt+1…9), **Add** (opens List) and **Groups** (opens Groups).
- Items on the pad read as they will print. Clicking an item opens its section editor with that item highlighted.
- Empty sections are one line high and get taller as items are added.
- A context strip shows chronic conditions, the last visit, **Repeat last visit**, and the save status (`aria-live`).

### 3.2 Editor panel

- A side panel that covers the *other* column, so the section being edited stays visible. There is no backdrop, and the pad behind stays clickable.
- Header: section title, shortcut, close. Tabs: **List (count)** and **Groups (count)**.
- The editor remembers the last tab used for each section, per doctor.
- Changes apply to the pad **straight away**. **Done** and Esc only close the panel.
- Footer: item count, **Copy from last visit**, **Save list as group**, **Done**.

### 3.3 List tab contract (every section except Rx and Follow-up)

| Element | Rule |
|---|---|
| Search box | A WAI-ARIA combobox. Matches label, Bangla label, synonyms and code (ICD-10 for diagnosis). |
| Suggestions | With an empty query: the doctor's top items for this section, by score (§7). While typing: matches, sorted by match quality, then score. Shows the use count or code. |
| Keyboard | ↓/↑ moves through suggestions. Enter adds the highlighted one. Enter with nothing highlighted adds only on an **exact or single match**, otherwise it shows "N matches, press ↓". Esc clears the query, then closes the panel. |
| Free text | "Add “…” as new" saves an unmatched entry as a **doctor-owned item** (§6.4), so it appears next time. |
| Added items | Each row: label, section-specific fields, **Note**, move up, remove. The note prints under the item. |
| Duplicates | Adding an item that is already in the list shows "already added". It doesn't add it twice. |

### 3.4 Groups tab contract (every section)

- Search groups, and filter **All / Mine / Clinic / Platform**.
- Left: the group list (name, item count, owner, use count). Right: a preview with a checkbox per item, **Tick all / Untick all**, **Add N selected**, **Replace current list**, and Delete (own groups only).
- Adding a group copies its items. Editing them afterwards doesn't change the saved group.
- Each use of a group bumps the group's score and every item added from it.
- **Save list as group** (footer) saves the current section list as a new doctor group: name, Bangla name optional, specialty defaults to the doctor's.

### 3.5 Whole-prescription templates

From **Save and print ▾ → Save whole Rx as template**: a group of kind `RX_TEMPLATE` that holds every section. Applying it fills each section, with the same tick and replace options in a dialog. It replaces `lib/personalTemplates.ts`.

---

## 4. Section catalogue

Each section is defined once in a **section registry** (client) that matches the `ClinicalTerm.section` values (server):

| Key | Title | Shortcut | Catalogue | Sub-types |
|---|---|---|---|---|
| `cc` | Chief complaint | Alt+1 | `ClinicalTerm` | — |
| `hx` | History | Alt+2 | `ClinicalTerm` | medical, investigation, drug, surgical, family, personal, other |
| `oe` | On examination | Alt+3 | `ClinicalTerm` + vitals config | findings, basic examination |
| `inv` | Investigation | Alt+4 | `ClinicalTerm` | — |
| `dx` | Diagnosis | Alt+5 | `ClinicalTerm` (with ICD-10) | — |
| `rx` | Rx | Alt+6 | `Medicine` + `GenericDoseRule` | — |
| `plan` | Treatment plan | Alt+7 | `ClinicalTerm` | — |
| `adv` | Advice | Alt+8 | `ClinicalTerm` (bilingual) | — |
| `fu` | Follow-up | Alt+9 | `ClinicalTerm` (follow-up texts) + day list | — |

Referral appears in the v4 prototype, but you didn't list it. It stays as an optional, hidden section, with no work planned for it until you ask for it.

---

## 5. Section specifications

### 5.1 Chief complaint (`cc`)

- **List:** complaint term. Fields: **duration** (number + days/weeks/months/years), **note**. Optional **side** (left/right/both) for terms flagged `sided`.
- **Groups:** complaint groups, e.g. "Viral fever, adult".
- **Pad/print:** `Fever, 3 days` with the note in italics underneath.

### 5.2 Diagnosis (`dx`)

- **List:** diagnosis term with ICD-10 code (shown muted, searchable by code). Fields: **status** (provisional / confirmed), **duration** (since when, optional), **note**.
- **Groups:** diagnosis groups, e.g. "Hypertension with diabetes".
- **Pad/print:** `Essential hypertension` plus `(provisional)` when provisional. Printing the code is a print-profile option.

### 5.3 History (`hx`)

- **Sub-types** shown as a chip filter above the list and stored per item: **Medical, Investigation, Drug, Surgical, Family, Personal, Other.**
- Fields by sub-type:

| Sub-type | Fields |
|---|---|
| Medical | since (duration), status (controlled / uncontrolled / resolved), note |
| Investigation | test, date, result + unit, flag (H/L/N), note. Also filled by **Move to history** from Investigation (§5.8). |
| Drug | medicine (searches the medicine catalogue), dose text, since, still taking yes/no, note |
| Surgical | procedure, year/date, note |
| Family | condition, relation (father, mother, sibling…), note |
| Personal | e.g. smoker / alcohol / diet / sleep. Value chips (smoker: current / ex / never; packs a day), note |
| Other | free label + note |

- **Groups:** a group can hold items of several sub-types (e.g. "Hypertensive diabetic").
- **Pad/print:** grouped by sub-type in that order, with sub-type labels.
- Patient-level history (allergies, chronic conditions) keeps living on `Patient`. **Copy from last visit** pulls the previous visit's history.

### 5.4 On examination (`oe`)

Three parts in one editor:

| Part | Content |
|---|---|
| **Basic examination** | A configurable vitals grid: height, weight, BMI (computed, Asian cut-off ≥ 23 flagged), BP, pulse, temperature, SpO₂, respiratory rate, RBS. It's prefilled from `QueueItem.vitalsJson` when the assistant has recorded vitals. Each value has its unit and an automatic flag (high/low). The admin sets the field list; the doctor can hide fields. |
| **Findings** | Finding terms with **value chips** from the term's preset values (e.g. Pallor: absent / mild / moderate / severe), free value, note. Specialty findings come from `specialtyModules.ts` (e.g. NYHA class for cardiology). |
| **Finding groups** | Groups tab, e.g. "Normal systemic exam" (all normal at once, then the doctor changes only the exceptions). |

**Pad/print:** one vitals line, then `Finding: value` lines.

### 5.5 Treatment plan (`plan`)

- **List:** plan terms (e.g. "Physiotherapy, 10 sessions", "Home BP log twice daily"). Field: **note**.
- **Groups:** plan groups.
- **Pad/print:** bullet lines under "Treatment plan".

### 5.6 Rx (`rx`): medicine and medicine groups

**List tab: search**

- One search across brand, generic, strength, form, company and drug class. Results are **grouped by generic**, and every row shows brand, form, strength and company.
- The doctor's usual brand for a generic is marked and listed first in its group. Allergy conflicts are marked in the results.
- Same keyboard contract as §3.3. Enter never guesses between several medicines.
- With an empty query: the doctor's most-used medicines, as one-click chips.

**List tab: medicine line editor**

| Field | Behaviour |
|---|---|
| Medicine | Brand + form + strength + generic + company. |
| **Medicine type** | The form selector (Tab, Cap, Syrup, Susp, Inj, Drop, Cream, Inhaler…). Changing the type offers the **same generic in that form** (switching to another brand if needed) and resets the units (tablet ↔ ml/teaspoon). |
| Dose | Slot chips (`1+0+1`, `1+1+1`, `0+0+1`, `1+1+1+1`, `½+½+½`…), a custom dose, and the unit always shown (tablet, ml, puff, drop). |
| When | After food / before food / with food / bedtime / empty stomach / as needed (PRN). |
| Duration | 3/5/7/14 days, 1/3 months, continue, custom days. |
| Instruction / note | Free text (Bangla allowed), printed under the line. |
| **Dosage suggestion** | An inline hint from `GenericDoseRule`: adult dose and max, child dose (mg/kg and ml using the patient's weight and the brand's concentration), kidney note (using creatinine if recorded), pregnancy note. **Use standard dose** applies it. |
| **Other brands** | "Alternatives (n)": brands of the **same generic, same form, same strength**, sorted A–Z or by price (never by sponsorship). **Switch** keeps the dose. **Set as usual** makes that brand the doctor's default for the generic. |
| **Defaults** | Dose fill order: (1) the doctor's default for this brand, (2) the doctor's default for this generic + form + strength, (3) the platform `GenericDoseRule` standard dose, (4) empty. The source is shown ("Your Seclo dose", "Standard dose, check it"). **Save as my brand dose** and **Use for every brand of this generic** write `DoctorMedicineDefault`. |
| Guardrails | A dose filled from the platform standard stays marked **Check dose** until the doctor confirms or edits it. Save and print asks for it to be confirmed first. |
| Alerts | **Allergy** (red): the generic matches the patient's allergy list or class; it blocks Save and print until the medicine is removed or the doctor overrides it (override recorded in the audit log). **Same generic twice** (amber): can be dismissed. |
| Bangla line | `১+০+১ টি, খাবার পরে, ১৪ দিন`. The language follows the print profile. |

**Groups tab: medicine groups**

- A group holds medicine lines **with their doses**. The preview shows each line and its sig with a checkbox.
- A medicine group can also carry **Advice and Follow-up** extras, shown as an "Also fill Advice and Follow-up" checkbox that is ticked by default.

### 5.7 Advice (`adv`)

- **List:** advice terms stored **in Bangla and English pairs**. Search works in English, Banglish and Bangla. Field: note.
- **Voice to text:** a mic button in the search box and in each note, reusing `DictationMic`/`voiceDictation.ts`. Advice and other non-medicine Mic use Chrome/Edge STT. Only medicine search uses local Whisper + Ollama. Dictated text first matches against advice terms; if none match, it's added as free text.
- **Groups:** advice groups, e.g. "Diabetic diet".
- **Print:** Bangla or English according to the print profile language.

### 5.8 Investigation (`inv`)

- **List:** test term. Each item is **Advised** (test to do) or **Report** (result received). Report fields: **date** (defaults to today, with "same date for all"), **result**, unit, reference range (from the term, editable), automatic **H/L/N flag** shown as a letter plus colour, last result for the patient (from `LabObservation`), note.
- **Move to history:** a button on each item. It moves the item to **History → Investigation** with date, result and note kept, and removes it from Investigation. It's for old reports the patient brings that are history, not today's work-up.
- Reports with a numeric value are also written to `LabObservation` on save (source `manual`), so trends work later.
- **Groups:** investigation groups (e.g. "Diabetes profile").
- **Pad/print:** "Reports" then "Advised", with the advised tests printed as a checklist.

### 5.9 Follow-up (`fu`)

- **Pre-text:** a list of follow-up phrases (Bangla/English), e.g. "রিপোর্ট সহ আসবেন", "খালি পেটে আসবেন", "জ্বর না কমলে আগে আসবেন". Several can be picked, and free text is allowed.
- **Day list:** quick chips (7 days, 14 days, 1 month, 3 months…) that the admin configures and the doctor can trim, plus a **date picker**. A chip sets the date to today + N. Picking a date shows "in N days". The chamber's closed days are flagged.
- **Groups:** follow-up groups, e.g. "Monthly review with reports".
- **Appointment:** see §10.
- **Pad/print:** `১ মাস পর (১৫/০১/২০২৭), রিপোর্ট সহ আসবেন`.

---

## 6. Presets, groups and specialties (platform admin)

### 6.1 Who owns what

| Owner | Can create/edit | Seen by |
|---|---|---|
| **Platform** (Super Admin / Admin in `web-admin`) | Terms, groups, dose rules, scores, specialties | Doctors whose specialty matches, or all doctors when the specialty is "general/all" |
| **Clinic** (later; not in Dec 31 scope) | Clinic groups | Doctors in that clinic |
| **Doctor** | Own items (from free text), own groups, own defaults | Only that doctor |

### 6.2 Specialty preset packs

- A term or group carries a `specialties[]` list (empty = all specialties).
- A doctor's catalogue = platform items for `general` + the doctor's `User.specialty` (+ extra specialties chosen in settings) + the doctor's own items.
- Seed packs for Dec 31: **General medicine** and the specialties already in `specialtyModules.ts` (start with cardiology, diabetology and gynaecology; add more when content is ready).

### 6.3 Admin screens (in `web-admin`)

1. **Presets → Terms:** a table per section, with filters for specialty, sub-type and active. Create/edit: label EN/BN, synonyms, code, sub-type, value options, unit and range (investigations), `sided` flag, specialties, platform score. CSV import/export.
2. **Presets → Groups:** create/edit groups per section (and whole-Rx templates). Pick items from terms or medicines, set order, extras (advice/follow-up for medicine groups), specialties, score.
3. **Presets → Dose rules:** per generic + form + strength: standard dose, timing, duration, adult/child/kidney/pregnancy notes.
4. **Scores:** platform score per item per specialty, plus a **per-doctor override**: search a doctor, see their top items per section with counts and scores, then pin, boost, lower or reset an item.
5. **Settings:** follow-up day list, vitals field list, ranking weights.

Every admin change bumps the catalogue version (§8.3), so doctors pick it up on their next sync.

### 6.4 Doctor-owned items

Free text that doesn't match anything is saved as a `ClinicalTerm` with `ownerDoctorId` set. It ranks like any other item. The admin can see popular doctor-owned items ("promote to platform").

---

## 7. Usage scoring and suggestion ranking

### 7.1 What we record

Every time an item ends up on a **saved** prescription (not on every click), we bump the doctor's usage for it:

- Terms: per `(doctor, term)`.
- Medicines: per `(doctor, medicine)` and per `(doctor, generic+form+strength)`.
- Groups: per `(doctor, group)` when a group is applied.

The bump happens locally first (IndexedDB, so the ranking updates straight away) and goes to the server through the sync outbox (`usage.bump` ops, sent in batches).

### 7.2 Score

```
doctorScore  = decayed use count; each use adds 1, half-life 90 days
platformScore = admin score for the doctor's specialty (0–100), else the general score
adminAdjust   = per-doctor override set by the platform admin (−100…+100), or pinned
finalScore    = 10 × doctorScore + adminAdjust + 0.5 × platformScore
```

The weights and half-life live in `OrgSetting` (`ranking.v1`) and can be tuned without a release.

### 7.3 Sort order in suggestions

1. **Match tier** (only while typing): exact > starts with > word starts with > contains > synonym/code match.
2. **Pinned** items (admin pin, doctor favourite).
3. `finalScore`, highest first.
4. Alphabetical.

For medicines, the existing `Medicine.boostScore`/`searchRank` act as the platform score until per-specialty medicine scores exist.

### 7.4 Doctor controls

- Star (favourite) an item from the suggestion row to pin it.
- "Hide from suggestions" on an item. It stays searchable.
- Doctors can't change platform or other doctors' scores.

---

## 8. Offline catalogue in IndexedDB

### 8.1 Why and what

Chambers lose power and internet. Search must never wait on the network. On first login we load the doctor's **catalogue pack** into IndexedDB. After that, only changes are downloaded.

### 8.2 Database `clinicalos` (Dexie)

| Store | Key | Indexes | Content |
|---|---|---|---|
| `medicines` | id | brandLc, genericLc, form, company | About 50k DGDA rows (Allopathic first; other systems behind a setting) |
| `doseRules` | id | genericKey | `GenericDoseRule` |
| `terms` | id | section, [section+subType], labelLc | Platform terms for the doctor's specialties + doctor-owned terms |
| `groups` | id | section, owner | Platform groups for the doctor's specialties + doctor groups |
| `usage` | [entityType+entityId] | section, score | The doctor's usage and scores |
| `defaults` | key | — | `DoctorMedicineDefault` |
| `drafts` | prescriptionId | patientId, updatedAt | Autosaved drafts (every change, debounced to 500 ms) |
| `meta` | key | — | Catalogue versions, last sync, doctor and specialty the pack was built for |

### 8.3 Sync

- `GET /catalog/manifest` returns a version (an `updatedAt` watermark) per store for this doctor.
- `GET /catalog/{store}?since=<watermark>&cursor=…` returns gzip JSON pages of about 5k rows: upserts and tombstones (`isActive=false`).
- First load: medicines are about 1.5 MB gzip. A progress bar shows while it loads, and the editor stays usable with server search until the pack is ready.
- Refresh: on login, every 6 hours, and when the app comes back online. The doctor never has to do anything.
- Doctor-side writes (groups, own terms, defaults, usage bumps, layout) go through the existing **sync outbox** (`sync/engine.ts`) with new op types. They apply locally first.
- Storage: ask `navigator.storage.persist()`. If IndexedDB is unavailable (private mode), fall back to server search.

### 8.4 Search engine

- A **Web Worker** builds an in-memory index from IndexedDB at startup. A prefix index on tokens (brand, generic, label, labelBn, synonyms, code) answers each keystroke in under 30 ms for 50k medicines.
- The worker returns ranked results using §7. The UI never touches IndexedDB on a keystroke.
- Electron desktop loads the same web build, so the same IndexedDB code works there.

---

## 9. Save, preview, print

### 9.1 Actions (header)

| Action | Result |
|---|---|
| **Save and print** (primary) | Validates (allergy alerts resolved, filled-in doses confirmed), saves the prescription, records usage, creates or updates the follow-up appointment, opens the preview, then prints. |
| ▾ **Save as draft** | Saves without printing. (The draft also autosaves to IndexedDB all the time.) |
| ▾ **Save whole Rx as template** | §3.5. |
| ▾ **Save and send SMS** | Only if SMS is enabled for the client; otherwise hidden. |
| **Print preview** | Full-screen, on demand. Paper size, profile and language switch. **Back to editing**, **Print**. |

### 9.2 Prescription data (schema v2)

`Prescription.content` (JSON, `schemaVersion: 2`) holds every section as structured items (§11.2). The legacy text fields (`chiefComplaint`, `diagnosis`, `advice`, `adviceBn`, `followUpDate`) and `MedicationLine` rows are **still written** from the structured data, so the pharmacy verify, patient share and old screens keep working.

### 9.3 Chamber print profile

A chamber has one or more print profiles (and each doctor can have their own per chamber). A profile defines:

| Area | Settings |
|---|---|
| Paper | A5 / A4 / Letter / custom mm, orientation, margins (mm), **pre-printed letterhead mode** (don't print header/footer; offset content by X/Y mm) |
| Header | Columns 2/3, slots bound to doctor name, degrees (EN/BN), BMDC, chamber name/address/phone/hours, logo, or custom text (reuses `PadSlot`) |
| Patient strip | Fields shown and their order: name, ID, age, sex, weight, date, phone, address, blood group, serial |
| Body | Columns 1/2, left/right ratio, which sections print and in what order (independent of the screen layout), section titles EN/BN, font size |
| Rx options | Print generic name (no / below brand / instead of brand), numbering, Bangla or English sig, show "Check dose" lines (never) |
| Footer | Slots: chamber hours, next visit, verify code, QR, custom text |

The existing `User.padLayout` is migrated into a default profile for each chamber the doctor works in. `PageSettingPage` becomes the profile editor, with a live preview using the same renderer.

---

## 10. Follow-up appointments

- When a prescription is saved with a follow-up date, we **upsert** an `Appointment(patientId, doctorId, chamberId, date, source = FOLLOW_UP, prescriptionId)`.
- Editing the follow-up date moves the appointment. Removing the follow-up cancels it. Re-saving doesn't duplicate it (unique on `prescriptionId`).
- Offline: the appointment op goes through the outbox and is created when sync runs.
- The assistant panel shows the day's follow-up appointments, and a patient with an appointment is suggested when the assistant searches. Queue serials stay as they are.
- The doctor's **Follow-ups due** list reads appointments instead of recomputing from prescriptions.

---

## 11. Data model changes (Prisma)

### 11.1 New models

```prisma
enum TermSection { CC HX OE INV DX PLAN ADV FU }
enum OwnerType   { PLATFORM CLINIC DOCTOR }
enum UsageEntity { TERM MEDICINE GENERIC GROUP }

model ClinicalTerm {           // catalogue item for every non-medicine section
  id, section TermSection, subType String?   // hx: medical|investigation|drug|surgical|family|personal|other; oe: finding|vital
  label, labelBn?, synonyms String[], code?  // ICD-10 for dx
  meta Json?                                 // value options, unit, refLow/refHigh, sided, vital key
  specialties String[]                       // [] = all
  ownerType OwnerType, ownerId String?       // doctor or clinic id
  platformScore Int @default(0)
  isActive, createdAt, updatedAt             // updatedAt drives delta sync
  @@index([section, isActive]) @@index([ownerType, ownerId]) @@index([updatedAt])
}

model PresetGroup {            // groups = templates, per section or whole Rx
  id, section String           // TermSection value or "RX" or "RX_TEMPLATE"
  name, nameBn?, items Json, extras Json?    // extras: advice + follow-up for medicine groups
  specialties String[], ownerType, ownerId?, platformScore Int @default(0)
  isActive, createdAt, updatedAt
}

model GenericDoseRule {        // platform dose suggestion
  id, genericKey String        // normalised generic + form + strength
  dose, timing, duration, adultNote?, childNote?, childMgPerKg Float?, renalNote?, pregnancyNote?
  updatedAt
  @@unique([genericKey])
}

model DoctorMedicineDefault {  // "my dose"
  id, doctorId, scope String   // BRAND | GENERIC
  key String                   // medicineId or genericKey
  dose, timing, duration, instruction?, preferredMedicineId?   // usual brand for a generic
  updatedAt
  @@unique([doctorId, scope, key])
}

model DoctorUsage {            // usage + admin override per doctor
  doctorId, entityType UsageEntity, entityId String, section String
  useCount Int, score Float, lastUsedAt DateTime
  adminAdjust Int @default(0), pinned Boolean @default(false), hidden Boolean @default(false)
  @@id([doctorId, entityType, entityId]) @@index([doctorId, section, score])
}

model SpecialtyScore {         // platform score per specialty (terms, groups, medicines)
  entityType UsageEntity, entityId String, specialty String, score Int
  @@id([entityType, entityId, specialty])
}

model Appointment {
  id, patientId, doctorId, chamberId?, date DateTime @db.Date
  source String                // FOLLOW_UP | MANUAL
  prescriptionId String? @unique, status String   // BOOKED | ARRIVED | CANCELLED | MISSED
  note?, createdAt, updatedAt
  @@index([chamberId, date]) @@index([doctorId, date])
}

model PrintProfile {
  id, chamberId String, doctorId String?    // null = chamber default
  name, isDefault Boolean, config Json      // PrintProfileV2 (§9.3)
  createdAt, updatedAt
  @@index([chamberId]) @@index([doctorId])
}
```

Changes to existing models: `Prescription.content Json?` + `schemaVersion Int @default(1)` + `printProfileId String?` + `printedAt DateTime?`. `User.extraSpecialties String[]`. `User.editorPrefs Json?` (screen layout, last tab per section, hidden vitals).

### 11.2 `Prescription.content` (schema v2)

```ts
type RxContentV2 = {
  schemaVersion: 2;
  cc:   { termId?: string; label: string; duration?: Dur; side?: "L"|"R"|"B"; note?: string }[];
  hx:   { termId?: string; subType: HxType; label: string; fields: Record<string,string>; note?: string }[];
  oe:   { vitals: Record<VitalKey, string>; findings: { termId?: string; label: string; value?: string; note?: string }[] };
  inv:  { termId?: string; label: string; mode: "advised"|"report"; date?: string; value?: string; unit?: string; ref?: [number, number]; flag?: "H"|"L"|"N"; note?: string }[];
  dx:   { termId?: string; label: string; code?: string; status: "provisional"|"confirmed"; note?: string }[];
  rx:   { medicineId?: string; brand: string; generic: string; form: string; strength: string; dose: string; unit: string; timing: string; duration: string; note?: string; doseSource: "brand"|"generic"|"standard"|"group"|"manual"; confirmed: boolean; allergyOverride?: string }[];
  plan: { termId?: string; label: string; note?: string }[];
  adv:  { termId?: string; label: string; labelBn?: string; note?: string }[];
  fu:   { date?: string; days?: number; texts: string[] } | null;
  groupsApplied: string[];  // for usage + analytics
};
```

---

## 12. API (NestJS)

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/catalog/manifest` | DOCTOR | Store versions for this doctor |
| GET | `/catalog/medicines?since&cursor` | DOCTOR | Medicine delta pages |
| GET | `/catalog/terms?since&cursor` | DOCTOR | Terms for the doctor's specialties + own |
| GET | `/catalog/groups?since&cursor` | DOCTOR | Groups for the doctor's specialties + own |
| GET | `/catalog/dose-rules?since` | DOCTOR | Dose rules |
| GET | `/catalog/usage` | DOCTOR | The doctor's usage rows |
| POST | `/usage/batch` | DOCTOR | Usage bumps (idempotent op ids) |
| POST/PATCH/DELETE | `/doctors/me/terms`, `/doctors/me/groups` | DOCTOR | Doctor-owned items and groups |
| PUT | `/doctors/me/medicine-defaults` | DOCTOR | Brand/generic defaults, usual brand |
| GET/PUT | `/doctors/me/editor-prefs` | DOCTOR | Screen layout and editor prefs |
| POST/PATCH | `/prescriptions` (v2 body) | DOCTOR | Save draft / save + print; writes content, legacy fields, lines, labs, appointment |
| GET/POST/PATCH | `/print-profiles?chamberId` | DOCTOR, ADMIN | Chamber print profiles |
| GET/PATCH | `/appointments?chamberId&date` | DOCTOR, ASSISTANT | Follow-up appointments |
| CRUD | `/admin/terms`, `/admin/groups`, `/admin/dose-rules` | ADMIN, SUPER_ADMIN | Presets by specialty, CSV import |
| GET/PATCH | `/admin/scores/specialty`, `/admin/scores/doctor/:id` | SUPER_ADMIN | Platform and per-doctor scores |

All new controllers use the existing `@Roles` RBAC and write to `AuditLog` for admin changes and allergy overrides.

**As built (2026-12-17).** The routes above are the plan. These are live:

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/catalog/manifest` | DOCTOR, ADMIN, SUPER_ADMIN | `termsRev`, `medicinesRev` (and `r<rev>` version strings) |
| GET | `/catalog/terms`, `/catalog/medicines` | DOCTOR, ADMIN, SUPER_ADMIN | Full gzipped pack with its `rev`; ETag `"r<rev>"` |
| GET | `/catalog/changes?kind=terms\|medicines&since=<rev>` | DOCTOR, ADMIN, SUPER_ADMIN | Rows changed after `since`; hidden rows as `removed`; `reset: true` past 5,000 rows |
| GET | `/doctors/me/groups?since=<rev>` | DOCTOR | The doctor's groups and templates changed after `since`, deleted ones as tombstones |
| POST | `/sync/push` ops `doctorGroup.upsert`, `doctorGroup.delete`, `doctorGroup.used` | DOCTOR | Offline-first group writes: client-made id, last edit wins, a use counted once per op |
| POST | `/prescriptions/sign`, `/sync/push` op `prescription.sign` | DOCTOR | `content` checked and cleaned (`parseContentV2`); legacy fields filled by `toLegacy` when not sent |
| POST | `/admin/presets/import` | ADMIN, SUPER_ADMIN | Also takes cleaned pack files (`prisma/presets/*.json`) |
| GET | `/doctors/me/items?since=<rev>` | DOCTOR | The doctor's terms, usual doses, medicine use and editor prefs changed after `since` (pages of 5,000, `hasMore`) |
| POST | `/sync/push` ops `doctorItem.put`, `doctorItem.delete`, `doctorItem.used` | DOCTOR | Offline-first item writes: last edit wins, counts only rise, a use counted once per op |
| GET | `/appointments?chamberId&date` or `&from&to` | DOCTOR, ASSISTANT, ADMIN, SUPER_ADMIN | Booked follow-ups; set from the prescription's follow-up date when it is signed |

Revisions come from one sequence per kind (`catalog_rev_seq`, `doctor_data_rev_seq`) through triggers that take a transaction advisory lock, so they become visible in commit order and a delta never skips a row. Catalogue rows are never hard-deleted: hiding is the tombstone.

---

## 13. Decisions needed

| # | Question | Proposed default |
|---|---|---|
| 1 | Referral section: keep it (hidden by default) or drop it? | Keep it hidden, no work until asked |
| 2 | Clinic-owned groups for Dec 31? | No, platform + doctor only |
| 3 | Do non-allopathic medicines (Ayurvedic, Unani, Homeopathic, about 17k rows) go into IndexedDB by default? | No, on via a setting |
| 4 | Which specialties get seeded presets for Dec 31? | General, cardiology, diabetology, gynaecology |
| 5 | Who writes the clinical seed content (terms, groups, dose rules) and checks it clinically? | Needs a named doctor reviewer |
| 6 | "Save and print" status: keep `DRAFT` + `printedAt`, or add a `FINAL` status? | `DRAFT` + `printedAt` (no sign in scope) |
| 7 | Must the client confirm that Save and print and follow-up appointments are in the Dec 31 reveal? (`CLIENT_DELIVERY_DEC31.md` shows print only) | Confirm with Kawsar before Phase 3 work starts |
| 8 | Are score weights (§7.2) fine to start with? | Yes, tune from pilot data |
