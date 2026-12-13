# Client delivery plan — 7 Dec to 31 Dec 2026

**Audience:** Kawsar + engineers · **Source of truth for client visits this month**  
**Related:** [`PHASE1_ONE_MONTH_DELIVERY_PLAN.md`](./PHASE1_ONE_MONTH_DELIVERY_PLAN.md) (older skeleton), [`DEMO_CLINIC_DAY.md`](./DEMO_CLINIC_DAY.md), [`DEMO_PHARMA_BIND.md`](./DEMO_PHARMA_BIND.md), [`client-progress/`](./client-progress/)

> Phase 1 clinic-day UI acceptance ([`DEMO_CLINIC_DAY.md`](./DEMO_CLINIC_DAY.md)) is still outstanding (non-tech reviewer). Do not block other engineering on that tick alone. **Live SMS/WhatsApp** is now **in scope for 31 Dec** (ops + demo).

---

## What the client sees now (updated 13 Dec)

On branch `client-demo`:

| Surface | Status for visits |
|---|---|
| **Assistant (web + desktop)** | **COMPLETE — always show.** Login, register/search patient, serial + vitals + fee, today’s queue, **Mic / field dictation**, **Save spelling** (BD name repairs). Same advanced desk as `main`. |
| Doctor desktop | **Starter / under development** — patient name, medicine → Rx draft, library shelf (**Part A**). Not the full workbench unless unlocked. |
| Admin | **Starter / under development** — reduced shell / pharma bind draft (**Part B**). Not Super Controls / plans / full Drug KB. |
| Explicitly **not** shown by default | Full doctor workbench, subscriptions/store, Super Controls, anatomy studio, pharmacy/patient production apps |

> **Plan change (13 Dec):** Client was told the **Assistant panel is complete** (web + desktop + voice). Part D is unlocked by default on `client-demo`. Other panels remain “still under development.”

> **Earlier (8 Dec):** Part B (admin pharma bind draft) was pulled forward; assistant was still a bare shell — that is superseded.

**Pharmaceutical product binding** means **both**:

1. **Focused product spotlight** — workbench left/bottom under queue (`PharmaSpotlight`)
2. **Doctor↔pharma search boost** — bound doctors see that company’s brands floated to the top of medicine search; unbound doctors keep normal relevance + global boost

---

## In scope by 31 Dec (client-visible)

1. **Assistant web + desktop (DONE — show now)** — login, register/search patient, serial + vitals + fee, today’s queue, **Mic / Alt+M dictation**, **Save spelling**, logout; no clinical chart (RBAC)
2. **Doctor desktop** — progress toward login, open queue patient, compose Rx, save/sign, print; pharma spotlight; bound search (still incomplete on `client-demo` until unlocked)
3. **Admin web** — progress toward users, chambers, pharma bind (still starter / partial on `client-demo`)
4. **Shared clinic-day loop** on one Postgres/API (assistant ↔ API already)
5. **3D anatomy studio** — unlock only when asked (Library kits)
6. **Live SMS / WhatsApp** — ops + Dec 31 demo path
7. **Client delivery style** — Assistant complete by default; other parts unlock only when Kawsar asks

## Out of scope by 31 Dec (serve later)

- Doctor **field** Mic / Helper as a marketed complete doctor feature (assistant Mic **is** in scope and shipped)
- Subscriptions, clinic store, plans, Mark-paid billing, public store
- Super Admin **Super Controls** (feature kill-switches, brand colors, maintenance banner, blocklist ops UI)
- Helper / diagnose (doctor)
- Library as a **product promise** (full curated guidelines/journals catalog marketed as complete — starter shelf / anatomy demo only)
- BMDC external, hosted `.exe` / update feed
- Advanced CDSS, pharmacy/patient production apps, FHIR-as-product, deep offline marketing claims

### What those deferred items are (brief)

| Item | What it is | Why it exists / purpose | Why later |
|---|---|---|---|
| **Clinic store** | Public web page (`web-store`) where a clinic picks a plan and downloads the desktop app | Commercial onboarding without sales hand-holding | Not needed to prove Rx + queue + bind |
| **Mark-paid billing** | Super Admin marks a clinic subscription paid/active after offline bKash/bank | Manual money collection until a payment gateway | No live gateway this month |
| **Public store** | Same storefront exposed for self-serve signup | Scale sales | Client demo uses seeded accounts |
| **Feature kill-switches** | Super Controls checkboxes that turn Helper/Mic/search/etc. off clinic-wide | Remote ops lockdown without redeploy | Client package only needs Pharma bind, not the full control panel |
| **Blocklist ops UI** | Admin field to hide drug name substrings from search | Compliance / remove bad brands from OPD search | Ranking + bind cover the paid-placement story |
| **Helper / diagnose** | Floating doctor chat that answers “how do I…?” and translates technical errors | Support non-tech users in-app | Nice-to-have; not the clinic-day loop |
| **Library as product promise** | Marketing the full guidelines/journals shelf as a finished content product | Long-term teaching/reference value | Anatomy studio is in scope; full content catalog is not |
| **BMDC external** | Call a partner API to verify BM&DC registration numbers | Trust / regulator alignment | Partner URL not available; format check is enough for now |
| **Hosted .exe / update feed** | API serves `/updates/desktop`; publish via Admin or `publish-desktop-update.ps1` | Real installs and auto-update in the field | Still need production `PUBLIC_API_URL` + first clinic `.exe` ship |
| **Advanced CDSS** | Deep drug–drug / pregnancy / renal dosing alerts | Clinical safety product | Only light inline alerts exist; depth is Phase 2 |
| **Pharmacy / patient production apps** | Full pharmacist verify UI + patient share PWA as shipped products | End-to-end Rx lifecycle outside the chamber | Doctor/assistant/admin prove the chamber loop first |
| **FHIR-as-product** | Selling FHIR Bundle export as an integration feature | Hospital / HIE interoperability | API foundation exists; not a client demo pillar |
| **Deep offline marketing claims** | Promising encrypted multi-day offline sync as bulletproof | Chamber internet drops | Sync foundation exists; don’t oversell yet |

---

## Bind model (Dec 31)

| Field | Role |
|---|---|
| `sponsorEnabled` + spotlight title/image/link | Focused product on doctor UI |
| `sponsorTargetMode` `all` \| `selected` + `sponsorDoctorIds` | Which doctors see spotlight |
| `sponsorCompany` | Case-insensitive match on `medicines.company` for **search re-rank** when that doctor is bound |

Bound doctor search: company matches float to the top (then global `boost_score` / favorites). Unbound doctors: unchanged order.

---

## Day-by-day calendar (7 → 31 Dec)

Work days = build; weekends = buffer / client visit polish only.

### Week A — Freeze client slices + pharma bind foundation (7–13 Dec)

| Date | Deliver / build | Client-visible part |
|---|---|---|
| **Sun 7 (done)** | Starter doctor + library + LAN share | Part A: Doctor starter shelf |
| **Mon 8 (today — plan shifted)** | API: `sponsorCompany` + search re-rank **and** Admin UI: bind doctors + company + spotlight (no Super Controls); seed Ayesha↔Square | **Part B draft: Admin pharma bind** (pulled from Tue 9) |
| **Tue 9** | Buffer / polish Part B shots in `docs/client-progress`; prep Part C | Part B polish (was build day) |
| **Wed 10** | Doctor: spotlight + bound search; hide mic/helper on client flags | Part C draft: Doctor bind demo |
| **Thu 11** | (plan) Assistant client slice | Superseded 13 Dec |
| **Fri 12** | Soft client visit if needed (Parts A+B) | Soft client visit |
| **Sat–Sun 13–14** | **Assistant FULL on `client-demo`** (web + desktop + voice); update live/unlock scripts + plan; doctor/admin stay starters | **Part D complete — client told** |

### Week B — Real prescribe loop + anatomy (15–21 Dec)

| Date | Deliver / build | Client-visible part |
|---|---|---|
| **Mon 15** | Doctor: queue → patient → Rx from API search | Part E: Prescribe path |
| **Tue 16** | Doctor: save/sign + print pad | Part E continued |
| **Wed 17** | Admin: users + chambers (no Plans/Subscriptions/Super Controls) | Part F: Admin ops |
| **Thu 18** | End-to-end clinic-day dry run | Internal rehearsal |
| **Fri 19** | Harden ranking edge cases; enable **3D anatomy** path in client unlock (Library → Anatomy studio) | Part G: Anatomy demo |
| **Sat–Sun 20–21** | Buffer; optional mid-month show of Parts E–F–G | Mid checkpoint |

### Week C — Live notify + packaging (22–28 Dec)

| Date | Deliver / build | Client-visible part |
|---|---|---|
| **Mon 22** | `client-demo` unlock map + live/LAN scripts | Delivery playbook |
| **Tue 23** | Seed/demo data polish; anatomy kits smoke | — |
| **Wed 24** | Bug bash: print, queue sync, bind targeting, 3D studio | — |
| **Thu 25** | Holiday buffer / light fixes | — |
| **Fri 26** | **Live SMS/WhatsApp:** buy credit → env → `AUTH_OTP_MODE=live`; OTP + share dry-run on real phone; non-tech clinic-day dry run | Pre-acceptance + Part H: Live notify |
| **Sat–Sun 27–28** | Fix list from dry run | — |

### Week D — Close Dec 31 package (29–31 Dec)

| Date | Deliver / build | Client-visible part |
|---|---|---|
| **Mon 29** | Final package freeze (Rx + bind + anatomy + live notify) | **Dec 31 package freeze** |
| **Tue 30** | Regression + LAN/client-demo scripts + shots | — |
| **Wed 31** | Client delivery day; hand deferred list (mic, store, Super Controls, etc.) | **Milestone delivery** |

---

## Definition of done (31 Dec)

1. **Assistant (done):** check in a patient with Mic/voice, serial/vitals/fee, queue — web and desktop.
2. Admin binds Doctor A to Pharma Company X and sets spotlight product (when that part is unlocked).
3. Doctor A opens patient, searches — Company X brands at top; spotlight; Rx saved/printed (when prescribe path unlocked).
4. Doctor B (unbound) searches — normal order.
5. Doctor opens **3D anatomy studio** from Library when unlocked.
6. **Live SMS/WhatsApp** path works for OTP and/or Rx share on a real handset (`AUTH_OTP_MODE=live`).
7. Subscriptions/store and Super Controls are **not** required in the demo. Doctor Mic/Helper remain optional unlocks.

## Client visit parts (progressive)

| Part | Status |
|---|---|
| **D** | **Assistant FULL (web + desktop + voice) — default on every visit** |
| A | Doctor starter (Rx draft + library shelf) — under development |
| B | Admin pharma bind / starter — under development |
| C | Doctor spotlight + bound search — unlock when asked |
| E | Full prescribe → print — unlock when asked |
| F | Admin users/chambers — unlock when asked |
| G | 3D anatomy studio — unlock when asked |
| H | Live SMS/WhatsApp notify — ops |

**Default visit:** checkout `client-demo`, then `powershell -File scripts/client-demo-live.ps1` → full Assistant + doctor/admin starters. Progressive unlock for other parts: `powershell -File scripts/client-demo-unlock.ps1 -Parts A,B,C,D,E,F,G`.
