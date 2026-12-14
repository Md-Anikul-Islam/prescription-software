# Client delivery plan — Dec 2026

**Audience:** Kawsar + engineers · **Source of truth for client visits this month**  
**Branch:** `client-demo`  
**Related:** [`DEMO_CLINIC_DAY.md`](./DEMO_CLINIC_DAY.md), [`DEMO_PHARMA_BIND.md`](./DEMO_PHARMA_BIND.md), [`client-progress/`](./client-progress/)

> **Plan reset (14 Dec):** Doctor panel (web + desktop) is revealed **day by day through 20 Dec**. Other panels (admin, etc.) — Kawsar decides later. Assistant remains **complete** and always showable.  
> Clinic-day UI acceptance ([`DEMO_CLINIC_DAY.md`](./DEMO_CLINIC_DAY.md)) is still outstanding (non-tech reviewer); do not block engineering on that tick alone.

---

## Surfaces at a glance

| Surface | Client status |
|---|---|
| **Assistant (web + desktop)** | **COMPLETE — always show** (login, register/search, queue, vitals, fee, Mic, Save spelling) |
| **Doctor (web + desktop)** | **Progressive unlock 14 → 20 Dec** (see calendar below). Never show month-excluded items. |
| **Admin / pharmacy / patient / store** | **Not planned for unlock this week** — decide later. Keep starters / do not demo full product. |

---

## Doctor panel — NOT for the client this month

Do **not** show, market, or unlock these on `client-demo` doctor (web or desktop) in December:

| Excluded | Meaning |
|---|---|
| Online / offline **sync** | Sync badge, outbox flush, conflict UI as a product feature |
| **Auto chamber** (location / geofence) | Automatic chamber switch from GPS |
| **Language** feature | EN/BN prescription language switch as a marketed control |
| **Signature** include / update / remove | Upload, change, or clear handwritten sign |
| After-sign **WhatsApp** + **next patient** | Post-sign automation chips / flow |
| **Sign + print** | Combined sign-and-print; client may get **print only** (pad print without digital sign) |
| **Support** (Helper / diagnose) | Floating support chat |
| Library **case studies** + **journals** | Those library kinds stay hidden / not demoed |

Everything else in the doctor panel that is already built may be shown by **20 Dec**, via the day-by-day path below.

---

## Doctor panel — target by 20 Dec (100% of *allowed* surface)

On **20 Dec**, client may see the doctor panel (web + desktop) **except** the exclusions above. That “allowed” package is the 100% bar used for daily %.

| Bucket | In by 20 Dec |
|---|---|
| Auth | Doctor login (password / OTP as seeded) |
| Day flow | Queue, open current / selected patient, patient demographics strip |
| Prescribe | Medicine search (DGDA), Rx lines, dose / frequency / days, advice |
| Speed | Favorites / last-used / chronic chips (if present) — no Helper |
| Safety | Light inline CDSS only (not marketed as deep CDSS) |
| Chamber | **Manual** chamber switch only (no auto geo) |
| Pharma | Spotlight + bound search ranking |
| Output | **Print pad only** (no sign, no sign+print, no after-sign WA/next) |
| Library | Guidelines + **3D anatomy** only — **no** case studies / journals |
| Mic | Field dictation on doctor is optional polish if ready; not required for 20 Dec % |

---

## Day-by-day doctor reveal (14 → 20 Dec)

| Date | Show the client (doctor web + desktop) | ~% of 20 Dec allowed doctor |
|---|---|---|
| **Mon 14 (today)** | **Prescribe draft (~20%):** patient strip (name/age/sex), DGDA search, Rx lines with dose/freq/days/**instruction**, advice box, guidelines teaser + roadmap. Still no login/queue/print/sign/Helper/sync. | **~20%** |
| **Tue 15** | Login + today’s queue → open patient into a restrained workbench (compose basics). | **~35%** |
| **Wed 16** | Full compose: lines, dose/freq/days, advice; favorites / chronic chips if stable. | **~50%** |
| **Thu 17** | **Print pad only** (draft → print). Still no sign / sign+print / WA / next patient. | **~65%** |
| **Fri 18** | Pharma spotlight + bound medicine search (Doctor A bound vs B unbound). | **~80%** |
| **Sat 19** | Manual chamber switch + light CDSS polish; dry-run the visit loop. | **~90%** |
| **Sun 20** | Library **guidelines + anatomy studio** only; freeze **allowed** doctor package for client. | **~100%** (of allowed) |

After 20 Dec: hold doctor at this allowed surface unless Kawsar unlocks something else. Admin / other panels = later decision. End-of-month packaging / live SMS ops stay separate (not doctor-panel %).

---

## What to show **today** (Mon 14 Dec)

**Doctor (~20% of 20 Dec allowed package)**  
- Desktop + web on `client-demo` in **starter mode** only (`npm run dev` / Electron starter).  
- **14 Dec refresh (not yesterday’s bare page):** patient name/age/sex, DGDA search, Rx lines + instruction chips, advice draft, guidelines teaser, day roadmap.  
- Do **not** open full workbench, Helper, sync, geo, language, signature, sign+print, WA/next, case studies, or journals.

**Also on screen (unchanged)**  
- **Assistant — 100% complete** (web + desktop + voice).  

**Admin**  
- Starter / stub only — not the focus this week.

**Visit command:** `git checkout client-demo` → `powershell -File scripts/client-demo-live.ps1`  
→ full Assistant + doctor **starter** + admin starter.

**Client wording today:** “Assistant desk is complete. Doctor prescribe is early (~one-fifth of what you’ll see by 20 Dec); we add a slice each day.”

---

## Pharmaceutical bind (still in doctor path — Fri 18)

| Field | Role |
|---|---|
| `sponsorEnabled` + spotlight title/image/link | Focused product on doctor UI |
| `sponsorTargetMode` `all` \| `selected` + `sponsorDoctorIds` | Which doctors see spotlight |
| `sponsorCompany` | Case-insensitive match on `medicines.company` for search re-rank |

Bound doctor: company matches float to the top. Unbound: normal order.

---

## Definition of done — doctor (20 Dec)

1. Doctor can log in, open a queue patient, compose Rx from API/DGDA search, and **print** the pad (**print only**).
2. Manual chamber works; **no** auto geo in the demo.
3. Pharma bind + spotlight demo works for bound vs unbound doctor.
4. Library shows **guidelines + anatomy** only — **no** case studies / journals.
5. Sync, language control, signature CRUD, sign+print, after-sign WA/next, and Helper are **absent** from the client story.
6. Assistant remains complete; admin/other panels not required for this doctor milestone.

---

## Unlock cheat-sheet

| Code | Meaning |
|---|---|
| **D** | Assistant FULL — default every visit |
| **Doc-20%** (today) | Doctor starter Rx draft |
| **Doc-35% → 100%** | Follow 15–20 Dec rows above |
| Admin / F / store / etc. | **Deferred** — Kawsar decides later |

Progressive script (when used): `powershell -File scripts/client-demo-unlock.ps1 -Parts …` — still prefer `client-demo-live.ps1` for the default visit (Assistant full + doctor starter).
