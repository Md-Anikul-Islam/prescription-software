# Production deployment to-do list

Last updated: 2026-12-30. Admin panel grouped menu and i-button help.

This is the single source of truth for production deployment tasks. Add tasks whenever a change needs a production action. Move a pending task to **Completed** only after verifying it on the production server, and record the date, deployed commit, and evidence. Never store secrets here.

## Pending for the next production deployment

### Company staff desk — `feat/company-staff-admin`

- [ ] Apply migration `20261230120000_company_staff` (new company roles, doctor journey, calls, and tickets). The Docker entrypoint runs `npx prisma migrate deploy`. For a non-Docker deployment, run that in `apps/api` before starting the new API.
- [ ] Create the real Sales, Agent, Call center, Support, Analytics, and Billing accounts from Admin → Company staff. Do not put those people on the clinic ADMIN role.
- [ ] Rebuild and publish the admin panel and the API together. Store clinic register accepts an optional referral code.
- [ ] Confirm a sales login cannot open Users or Chambers, and a doctor login still opens the clinic app after a journey status change.

### Admin panel help — `feat/admin-ux-help`

- [ ] Rebuild and publish the admin panel so the grouped menu, page **i** buttons, and plain company labels are live. This change has no database migration.


### Redis, live updates and sessions — [PR #25](https://github.com/Zis-an/prescription-software/pull/25) and cache fixes (`7ee2adc`)

- [ ] Apply all pending database migrations, including `20261228120000_assistant_presence`, `20261228180000_sessions` and `20261228190000_cache_revisions`. The Docker entrypoint `apps/api/docker-entrypoint.sh` runs `npx prisma migrate deploy` automatically. For a non-Docker deployment, run `npx prisma migrate deploy` in `apps/api` before starting the new API. Verify with `npx prisma migrate status`.
- [ ] Verify that the `cache_revisions` table and its triggers exist.
- [ ] Start Redis 7 and set `REDIS_URL`. Redis is required in production. Use a strong `REDIS_PASSWORD`, keep Redis private, and set a memory limit with `noeviction` (see `docker-compose.yml`).
- [ ] Keep Redis caching enabled: leave `REDIS_CACHE_ENABLED` unset or set it to `1`. If several environments share one Redis server, give each a distinct `REDIS_CACHE_NAMESPACE`.
- [ ] Apply the updated `infra/nginx/web-app.conf.example` to the production web server for all six panels: doctor, assistant, admin, patient, pharmacy and store. Preserve each server's actual domain, root and upstream. HTML must return `Cache-Control: no-store, must-revalidate`; hashed `/assets/` files are cached permanently, and missing assets return 404.
- [ ] If the scaled Nginx setup is used, apply the updated `infra/nginx/nginx.scale.conf` (`proxy_buffering off`, `proxy_read_timeout 75s`).
- [ ] Run `nginx -t`, then reload Nginx. If a CDN is in front of the panels, purge old HTML once and make sure the CDN respects the new cache headers.
- [ ] Build and publish all six web panels from the release commit so they include the update notice. For panels served with the API under `/api`, build with `VITE_API_URL=/api`.
- [ ] Publish a new Windows desktop release so desktop users receive the layout and catalog update changes (see `docs/DESKTOP_UPDATE_FEED.md`).

### Prescription editor — [PR #26](https://github.com/Zis-an/prescription-software/pull/26)

This PR adds no database migration of its own.

- [ ] Load the new preset terms by seeding the database. Docker seeds on every API start; check the logs for seeding errors or a skipped seed. For a non-Docker deployment, run `npm run prisma:seed` in `apps/api` (or `npx prisma db seed`).
- [ ] Print a prescription with eye glass, physiotherapy and diet items.
- [ ] Add findings on the dental chart, save, and reopen the prescription.
- [ ] Search and add items in a few prescription sections, including with the mic.

### Patient records, barcode scan and reports — `feat/patient-records-reports`

- [ ] Apply the migrations `20261228100000_patient_records` (numbers every existing patient and adds the attachment and certificate tables) and `20261229100000_patient_delete`. The migration step above covers both.
- [ ] Keep patient attachments on permanent storage. `docker-compose.yml` keeps them in `apps/api/uploads`; elsewhere set `ATTACHMENT_UPLOAD_DIR` to a permanent folder the API can write to.
- [ ] If the scaled setup (`docker-compose.scale.yml`) is used, first give all API servers one shared attachment folder. It has none now, so a file uploaded to one server is missing on the other and is lost when the container is recreated.
- [ ] Add the attachment folder to the backups, together with the database.
- [ ] Over HTTPS, scan a printed patient barcode with a phone camera and with a USB scanner. Browsers block the camera without HTTPS.
- [ ] In Admin, add a sponsor's brands and check that they come first in a doctor's medicine search.
- [ ] Upload an attachment, print a certificate, and delete a test patient; check that the patient's prescription is still in the database.
- [ ] After that delete, confirm the patient is gone from search, the queue, appointments and the prescription list, including on a second computer after it syncs.

### Pictures in On examination — `feat/clinical-diagrams`

No migration, seed or setting is needed. Deploy the API with the doctor panel: its list of patient-only forms has a new entry and it accepts more fields per form.

- [ ] Have a doctor check the 27 new pictures and their labels before clinics use them, above all the dermatomes, brain and pregnancy.
- [ ] Print a prescription with 15 or more medicines on the clinic's own pad and on blank paper: 2 or more pages, each with header, patient, page number and footer in place, and no empty page at the end. On a pad, load enough pads.
- [ ] Add a picture with two marks, print it on the clinic's own A5 or A4 pad, save, and reopen the prescription.

### Search from one letter — `feat/rx-search`

No migration. Publish the API and the doctor panel together so medicine matching stays the same on both.

- [ ] Search a rival brand of a bound generic and confirm the bound brand stays first, including when the doctor's computer already has the catalogue.
- [ ] Search a medicine by one letter, by a word inside the name, and by strength.

### Per-doctor spotlights

This change adds no database migration. The existing spotlight is carried over automatically. If it was shown to all doctors, it arrives turned off with no doctors assigned, because there is no longer a default spotlight.

- [ ] Deploy the API before the admin and doctor web panels.
- [ ] Make sure the spotlight upload folder (`SPONSOR_UPLOAD_DIR`, default `apps/api/uploads/sponsor`) is on persistent storage. New images go in its `items/` subfolder.
- [ ] Check that the previous spotlight appears in Admin → Pharma bind. If it is off with no doctors, assign doctors and turn it on. Add a second spotlight for another doctor and confirm each doctor sees only their own below the Rx editor and on the login screen after signing out. A new device and an unassigned doctor must see none.
- [ ] Publish a new Windows desktop release. Older desktop builds show per-doctor spotlights in the Rx editor, but their login screen shows no spotlight.

### Search blocklist and offline Max Rx lines

This change adds no database migration.

- [ ] Before deploying, note the current blocklist and Max Rx lines. The old seed script resets both on every API start, so re-enter them in Admin → Super controls if they were lost.
- [ ] Deploy the API first and replace every old API instance. An old instance that saves controls drops the new blocklist types and spotlights.
- [ ] Rebuild and publish the admin and doctor web panels, and publish a new Windows desktop release. Older doctor builds only get the server-side search filter and the sync-time line limit.
- [ ] In Admin → Super controls, check that earlier blocklist terms are still listed. Block a test generic, confirm a doctor cannot add it (also offline), then remove it.
- [ ] Restart the API once and confirm the blocklist and Max Rx lines are unchanged.
- [ ] Publish the admin panel so Super controls → Doctor features lists patient registration, queue, and offline sync, and those switches stay in step with Clinic ops.
- [ ] Deploy the API before the admin, doctor, and assistant panels. Existing plans without the new feature keys stay on, because a missing plan key is treated as on. After deploy, open Admin → Super controls and confirm Doctor features, Clinic ops, and the clinic/doctor lock section save, then turn a test lock off and on again.
- [ ] Publish the doctor and assistant panels, and a Windows desktop release, so locked appointments, accounts, queue display, specialty sections, and templates hide or refuse the action.
- [ ] Deploy the API, then restart it once so it creates the Free plan and writes any missing feature keys onto existing plans. Confirm Admin → Plans lists Free and that each plan edit form shows all 26 features.
- [ ] Publish the store and doctor panels. Register a test doctor and choose a paid plan; confirm that plan is assigned and checkout starts. Register another test doctor with no plan and a clinic name other than Default chamber; confirm the clinic is ACTIVE on the Free tour, prescriptions cannot be signed, and the chamber is named Default chamber. Rename that chamber, then remove both test clinics.
- [ ] Publish the admin panel, then open Admin → Subscriptions and confirm the clinic and payment tables filter by search, status, plan, and payment. Do not reseed production just to add the local demo clinics.
- [ ] Publish the admin panel, then open Admin → Super controls and confirm each section shows an i button instead of a How to use paragraph. Open one i button in English and one after switching to বাংলা.
- [ ] Deploy the API, then restart it once so stored plans drop their doctor and assistant caps. Publish the admin, store, and doctor panels. Confirm Admin → Plans has no doctor or assistant limit, the store and Clinic plan pages list features only, and a clinic can add another doctor after the old plan seat count.
- [ ] Publish the admin panel, then open Admin → Plans → Edit plan and confirm the Store listing checkbox has a caption explaining that it shows or hides the plan in the store.
- [ ] Publish the admin panel, then open Admin → Super controls → One clinic or one doctor. Search a clinic by name, switch to One doctor, and search a doctor by name. Confirm the feature boxes follow the picked clinic or doctor.
- [ ] Deploy the API before the admin panel. Open Admin → Chambers and confirm each Default chamber shows its clinic and doctor. Open Login code help and confirm it starts on Active codes. Open a Default chamber, confirm its clinic and doctor, and open Edit in a modal without saving. Open Print profile and confirm it opens in a modal. Open Doctor library, search an article, and open Edit in a modal without saving. Open Clinical presets → Details and confirm it opens in a modal. Open Audit and search a person name. Open Users, open Password for a test account and cancel without saving, and open Chambers and cancel without saving. Open Sync conflicts, switch Status to All, and confirm a closed case shows Closed and Reopen.

### Admin-managed print profiles and Super controls autosave

These changes add no database migration.

- [ ] Run `npm ci` in `apps/web-admin` (new dependencies) and build it from the full repository checkout, because the admin build includes `apps/web-doctor/src/print-profiles`.
- [ ] Deploy the API before the admin web panel, then rebuild and publish the admin and doctor web panels. Confirm the admin build succeeds. `print-admin.html` must be served with the admin panel and allowed in a same-origin frame (no `X-Frame-Options: DENY` or `frame-ancestors 'none'` on it).
- [ ] In Admin → Chambers → **Print profile**, create a profile for a test doctor and confirm that doctor sees it in their app.
- [ ] Change one Super controls setting and confirm it saves without a Save button.
- [ ] Publish a new Windows desktop release. Older desktop builds print admin-made layouts but ignore a signature that an admin saved in the profile, and saving the profile there removes that signature.

### Earlier one-time data task

- [ ] Check whether `scripts/fill-past-notes.mjs` has already been applied in production. If not, run it without arguments to preview, then with `--apply` to write (see `docs/DEVELOPER.md`).

### Remaining go-live checks from `docs/REDIS_PLAN.md`

- [ ] Each web app is served over HTTPS with the API under `/api`; HTTP/2 is enabled where HTTPS ends.
- [ ] `CORS_ORIGINS` lists the real app addresses and is not `*`.
- [ ] The server has a real `JWT_SECRET` and `REDIS_PASSWORD`. Preserve existing production secrets unless a rotation is intended.
- [ ] `TRUST_PROXY_HOPS` equals the number of proxies.
- [ ] Choose `SMS_DAILY_LIMIT` (2000 a day unless set).
- [ ] Test payment retry against the SSLCommerz sandbox.
- [ ] Test the Windows desktop app: sign in, make offline changes, reconnect, and confirm they sync.

### Deferred acceptance

- [ ] A non-tech reviewer runs and ticks `docs/DEMO_CLINIC_DAY.md`. Kawsar will schedule this; do not block other engineering work on it.
- [ ] Configure live SMS/WhatsApp credit and `AUTH_OTP_MODE=live` together with the clinic-day acceptance.

## Every production deployment

### Before

1. Read this list and review changes since the last production deployment, including merged PRs. Add any missing tasks.
2. Tell Kawsar the pending tasks.
3. Deploy from the latest `main`, unless Kawsar specifies another release.
4. Run the relevant tests and builds.
5. Back up the production PostgreSQL database and the current Nginx configuration. Record the currently deployed commit and keep the previous API and web builds for rollback.

### During

1. Install dependencies and build the API and panels.
2. Apply database migrations before serving traffic with the new API.
3. Deploy the API, then the web panels, then any required desktop release.
4. Complete the pending tasks above.

### After

1. Check `/health` and `/ready`. `/ready` should report the database and Redis as available and include cache statistics.
2. Check API logs for migration, seeding, Redis or cache errors.
3. Check response headers on every panel and on `/content-version` (`Cache-Control: no-store` for the API).
4. Check login, patient and prescription access, and live updates.
5. Change a non-sensitive shared setting or plan and confirm the affected panels show the new value. Restore the original value if it was only a test.
6. Confirm an already open web panel shows the reload notice after a new web deployment.
7. Move verified tasks to **Completed**, add the deployment to the history, and tell Kawsar what remains.

## If Redis caching causes a problem

Set `REDIS_CACHE_ENABLED=0` on every API server and recreate or restart the API so it picks up the change. With Docker Compose, recreate the containers (`docker compose up -d`); a plain restart does not reload `.env`. The API then reads PostgreSQL directly, while Redis continues to handle live updates, login codes and limits. To re-enable caching, remove the variable or set it to `1` and recreate or restart the API.

Do not flush the entire Redis database: it also holds login codes, rate limits and background jobs.

## Completed

_No production tasks have been verified as completed yet._

## Deployment history

| Date | Commit | Result |
|---|---|---|
| — | — | No production deployment recorded yet. |
