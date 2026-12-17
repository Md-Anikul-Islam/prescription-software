# Clinical OS vs DoctorKoi — sales battle card

**Audience:** Client conversations (what to say / what not to claim)  
**Updated:** 2026-12-14  
**Product on `main`:** Clinical OS doctor workbench now ships specialty modules + clinical calculators alongside chamber/governance strengths.

---

## One-line position

Clinical OS is the **multi-role clinical practice OS** (doctor + assistant + admin + pharmacy + DGDA catalog) with a **hardened desktop shell**. DoctorKoi is a **mature single-doctor Rx desktop** with dense specialty/calculator UI and AWS Amplify cloud — weaker on chamber RBAC, catalog governance, and Electron security defaults.

---

## What to say (safe claims)

| Claim | Evidence on Clinical OS |
|---|---|
| Full chamber day: assistant check-in → doctor Rx → print/share | Assistant desk + doctor workbench + PadRender |
| Drug catalog is governable (DGDA sync, ranking, pharma bind) | Admin medicines / DGDA / bind flows |
| Multi-role RBAC, not “one doctor login for everyone” | Nest JWT roles: doctor, assistant, admin, pharmacy, patient |
| Desktop security posture is stricter than typical Electron Rx apps | Hardened Electron defaults vs competitor’s open DevTools/backup surface |
| Doctor chart is specialty-aware | **Clinical tools** → 16 specialty sheets (cardio, DM, gynae, dental, eye, ENT, onco, derm, rheum, neuro, GI, renal, ortho, chest, psych, peds) |
| Clinical calculators on the pad path | BMI, BMR, BSA, TDEE, IBW, MAP, eGFR, CHA₂DS₂-VASc, GCS, APGAR, ASDAS, TNM, QTc — apply into O/E |
| Dense Rx compose | Complaint, history, O/E, diagnosis, investigation chips, labs→CDSS, meds, bilingual advice, follow-up, templates, sign+print |
| Offline-first + own API | Local sync/outbox + Nest/Postgres — not locked to Amplify |

## What not to claim (this month / ever without proof)

| Avoid | Why |
|---|---|
| “We have every DoctorKoi specialty calculator depth pixel-for-pixel” | We cover the major modules; some niche charts (diet/DMARD/vaccination/hirsutism) are still backlog |
| “Cloud Amplify parity” | Different model — own API; don’t sell Amplify features you don’t run |
| “Signature / sync / geo / Helper / library already shown to every client” | Client-demo progressive reveal may hide these; product on `main` has them |
| “Amazon-grade security because they use AWS” | Amplify ≠ secure desktop defaults; don’t overclaim the inverse either — say **harder Electron hygiene + RBAC** |
| “Clinic-day accepted” | Non-tech clinic-day checklist in `DEMO_CLINIC_DAY.md` still outstanding |

---

## Objection handling

**“DoctorKoi already has more specialty UI.”**  
→ Open **Clinical tools** on the workbench: specialty sheets seed complaint / O/E / dx / investigations in one apply. Calculators cover body, cardio, renal, neuro, obs, rheum, oncology. Visit presets now include cardio, renal, neuro, derm, ortho, ANC, dental.

**“They’re on AWS cloud.”**  
→ We run a practice-owned API with chamber RBAC, DGDA governance, and offline sync. Cloud vendor logo ≠ clinical workflow or catalog control.

**“Can assistants and doctors share one PC safely?”**  
→ Separate roles, queue ownership, allergy edits doctor-only, org controls from Super Admin — DoctorKoi-style single-surface apps typically don’t.

**“Print quality?”**  
→ BD pad A4/A5 via PadRender, bilingual instructions, signature on pad. Strong on `main`.

---

## Gap backlog (effort × client impact)

Ordered for closing remaining DoctorKoi maturity edges. **Impact** = how often a specialist client notices. **Effort** = eng days rough.

| # | Gap | Impact | Effort | Notes |
|---|---|---|---|---|
| 1 | Niche specialty charts: Diet / DMARD / Vaccination / Hirsutism | Med | M | DoctorKoi-named sheets; add as specialty sub-tabs |
| 2 | Growth percentile curves (WHO) | Med (peds) | M | Beyond categorical growth field |
| 3 | Visual acuity / refraction worksheet depth | Med (eye) | S–M | Expand ophthalmology sheet |
| 4 | More specialty visit presets (ENT, onco, psych…) | Med | S | Templates already expandable |
| 5 | Treatment-plan field distinct from advice | Low–Med | S | Optional pad column |
| 6 | Calculator history / favorites per doctor | Low | S | Local prefs |
| 7 | Server-backed personal templates (not PC-only) | Med | M | Sync templates across devices |
| 8 | Live SMS/WhatsApp OTP credit | Ops | Ops | Deferred with clinic-day |
| 9 | Clinic-day non-tech acceptance | High (trust) | Ops | `DEMO_CLINIC_DAY.md` — owner: Kawsar schedules |
| 10 | Client-demo progressive reveal vs full `main` | Sales | Docs | Keep presentation thin; capability lives on `main` |

---

## Scoreboard (after this ship)

| Area | DoctorKoi | Clinical OS (`main`) | Say in room |
|---|---|---|---|
| Doctor Rx compose | Strong | **Strong** | Yes |
| Specialty modules | Strong | **Strong (16 sheets)** | Yes |
| Calculators | Strong | **Strong (13+)** | Yes — list majors |
| Print | Strong | Strong | Yes |
| Sign | Strong | Built | Per demo unlock |
| Assistant desk | Weak | **Strong** | Lead with this |
| Admin / DGDA / bind | Weak | **Strong** | Lead when unlocked |
| Multi-role RBAC | Weak | **Strong** | Lead |
| Cloud Amplify | Strong | Different (own API) | Don’t claim Amplify |
| Electron security | Weak | **Stronger** | Yes |
| Voice intake | Weak | Strong (assistant) | Yes |

---

## Reminder

Clinic-day UI acceptance (`docs/DEMO_CLINIC_DAY.md`) and live OTP credit remain outstanding ops items — do not block engineering, but don’t claim “clinic validated” until ticked.
