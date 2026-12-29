# Production deployment to-do list

Last updated: 2026-12-29. Reviewed through `main` at `de616c0` (merge of PR #29).

This is the single source of truth for production deployment tasks. Add tasks whenever a change needs a production action. Move a pending task to **Completed** only after verifying it on the production server, and record the date, deployed commit, and evidence. Never store secrets here.

## Pending for the next production deployment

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
