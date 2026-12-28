# Redis, real-time updates and sessions: implementation plan

Written 2026-12-27 against `main` at `24b7a9c`, updated 2026-12-28 as the work landed. Delivery: 2026-12-31. Market launch: January 2027.

> **Current cache behavior (after merge):** caching now uses PostgreSQL revision triggers instead of manual deletion. See [`DEVELOPER.md`](./DEVELOPER.md) 6.4. The cache details below describe the original implementation.

**Start with the status below.** The phases after it are the original plan, ticked off; where they differ from the code, "Different from the plan" and [`DEVELOPER.md`](./DEVELOPER.md) 6.4 and 6.5 are right.

## Status (2026-12-28)

All on one branch, `feat/redis-realtime`, pushed 2026-12-28.

| Phase | State |
|---|---|
| 0 Urgent fixes, 1 Redis, 2 Real-time, 3 OTP, limits, payments, plan signal and cache | Done and tested |
| 5 Caching, online status, presence table | Done and tested |
| 6 Background message retries | Done and tested. **Reminders not built:** decision 4 |
| 4 Refresh tokens and sessions | Done and tested (doctor, assistant, admin, desktop). The web servers still need the `/api` rule |

**Different from the plan**

- **2.2** Streams use normal routes, not `@Sse`: Nest answers 200 before the subscription and chamber checks finish, so another clinic would not get a real 403.
- **2.4** A timed pause saves nothing when it ends, so the queue and the screen also reload at that moment.
- **3.3** SSLCommerz answering with an error page used to mark a payment `FAILED`. It now stays `PENDING` and is checked again.
- **6** The first send stays in the request, so people see the true result; only a failure goes to the background. Jobs hold only database IDs, so no code, phone or patient detail is in Redis.
- **0.3** After 10 wrong passwords the right one is refused too, for up to 15 minutes. OTP login still works.
- **4** The access token is in `localStorage`, not memory: a reload must work offline, and tabs share it. The refresh token is where scripts cannot read it.
- **4** The plan's "old token after 30 seconds = stolen" would sign out a doctor whose connection dropped during a renewal. The old token now keeps working until the new one is used; only after that is it treated as stolen.
- **4** The cookie is sent to the whole address, not only two routes, so it works with and without `/api`. It is `Secure` when the page is on HTTPS.
- **4** If an app and the API are on unrelated domains the cookie cannot work, so that login lasts 7 days instead of failing after 15 minutes.

**For the other developer**

1. `git fetch`, switch to `feat/redis-realtime`, then in `apps/api`: `npm install && npx prisma migrate deploy && npx prisma generate`. Two new migrations: `assistant_presence` and `sessions`.
2. Set up each web app from `infra/nginx/web-app.conf.example` (static files, with the API under `/api`), and build with `VITE_API_URL=/api`.
3. In new screens call the API only with `request()` / `authFetch()` (doctor) or `api()` (assistant, admin). Never put a token in a `fetch` yourself.
4. New writes that change the queue, appointments or patients must publish a signal: `docs/DEVELOPER.md` 6.4.
5. Build and install the Windows desktop app once: sign in, restart it, unplug the network, change something, plug it back in.
6. Patient, pharmacy and store apps do not sign in to the API today, so they need nothing. When one does, use `apps/shared/session.mjs` and add its name to `APPS` in `sessions.service.ts`.

**Before going live**

- [ ] Each web app served with the API under `/api` (see above), over HTTPS
- [ ] `CORS_ORIGINS` lists the real app addresses, not `*`
- [ ] Real `JWT_SECRET` (`openssl rand -base64 48`) and `REDIS_PASSWORD` (`openssl rand -hex 32`) in the server's `.env`
- [ ] `TRUST_PROXY_HOPS` equals the number of proxies
- [ ] HTTP/2 where HTTPS ends
- [ ] Choose `SMS_DAILY_LIMIT` (2000 a day unless set)
- [ ] Payment retry against the SSLCommerz sandbox (tested only with a stand-in)
- [ ] Windows desktop app: offline changes, then reconnect (sign-in, restart and starting offline are tested on a Mac)

## 1. Goal

- Queue, appointment and patient changes reach every device in about a second.
- Login codes and rate limits survive a restart and work with two API servers.
- Later: refresh tokens with "log out this device", caching, and background SMS/email.

**How the parts fit:** a write is saved in PostgreSQL → the API publishes a signal through Redis → each API server passes it to its connected devices over SSE → each device reloads through the normal API.

## 2. Rules for every phase

1. **PostgreSQL holds the real data.** Losing everything in Redis must never lose clinic data or sessions.
2. **Signals carry no patient data.** Only a type and a chamber ID. Devices reload through endpoints that already check permission.
3. **Publish after the transaction commits**, never inside `$transaction`. Otherwise devices reload the old data.
4. **A failed publish never fails the write.** Log it; polling catches up.
5. **`REDIS_URL` is optional in development.** Without it, use in-memory versions. In production, refuse to start without it.

### When Redis is down

| Feature | Behaviour |
|---|---|
| Queue, appointments, prescriptions | Work normally |
| Real-time | Same-server signals still work; polling covers the rest |
| Rate limits | Fall back to the per-server counter |
| Password login | Works |
| OTP login | Returns 503 "try again, or use your password" |
| Cache | Reads PostgreSQL |
| Background jobs | Not accepted until Redis returns |

## 3. Order

The original order. In the end every phase went into one branch.

| Step | Work | When |
|---|---|---|
| 1 | Phase 0: urgent fixes, plus login limits in memory | Dec 28, own PR |
| 2 | Phase 1: Redis foundation | Dec 28–29 |
| 3 | Phase 2: real-time, **queue only** (doctor, assistant, waiting-room screen) | Dec 29–30 |
| 4 | Phase 2: appointments and patients | Only if the queue is stable |
| 5 | Phase 3.3: payment retry | Before the first paying clinic |
| 6 | Phases 3.1, 3.2, 3.4, 3.5: OTP and limits in Redis, subscription signal, SMS cap | Before the first paying clinic |
| 7 | Phase 3.6: subscription cache. Phase 5: online status | Later in January |
| 8 | Phases 4, 5 and 6: the rest | After that |

**If time runs short:** ship Phase 0 alone. Polling already works. This order assumes one API server on Dec 31; with two, Phases 3.1 and 3.2 must come first.

## 4. Running it locally

```bash
brew install redis && brew services start redis
redis-cli ping                               # PONG
```

Add `REDIS_URL=redis://localhost:6379` to `apps/api/.env`. Without it the API uses in-memory versions.

---

## Phase 0: Urgent fixes

### 0.1 Doctors are logged out by a network drop

`apps/web-doctor/src/lib/auth.tsx`, `refresh()`: its `catch` calls `api.logout()` for any error, and it runs every 12 seconds.

`request()` in `api/client.ts` already clears the login on a real 401. So the `catch` should only follow that:

```ts
} catch {
  // A real 401 has already cleared the token. Anything else is a network or server problem: stay signed in.
  if (api.isAuthed()) return api.getSession();
  setSession(null);
  return null;
}
```

- [x] Stop the API for 30 seconds: the doctor stays signed in, and the app recovers
- [x] Use an invalid token: the doctor is signed out

### 0.2 The public default JWT secret is accepted

`auth.module.ts` and `jwt.strategy.ts` reject only an empty secret or `dev-secret`. The default in both compose files and `.env.example` passes.

- [x] Move the check to one helper, `apps/api/src/auth/jwt-secret.ts`, used by both files
- [x] In production, reject: empty, `dev-secret`, anything starting with `change-me`, and fewer than 32 characters
- [x] In `docker-compose.yml` and `docker-compose.scale.yml`, use `${JWT_SECRET:?set JWT_SECRET in .env}`
- [ ] Generate the real one: `openssl rand -base64 48`

### 0.3 Login has no attempt limit

In memory for now; Phase 3.2 moves the counters to Redis.

- [x] `app.set("trust proxy", …)` and `req.ip` everywhere (moved from Phase 3.2)
- [x] Wrong passwords: 10 per account per 15 min, cleared by a correct one
- [x] Per IP: login 100 and OTP 30 per 15 min, registration 20 per hour

**Secret change:** changing the secret on a running server signs everyone out once. Do it outside clinic hours. The Docker image runs as production, so local Docker needs a real secret too.

---

## Phase 1: Redis foundation

```bash
cd apps/api && npm install ioredis
```

**New files in `apps/api/src/redis/`**

- [x] `redis.module.ts`: global module, imported in `app.module.ts`
- [x] `redis.service.ts`: owns the connections
  - **Commands:** `maxRetriesPerRequest: 1`, `enableOfflineQueue: false`, so requests fail fast instead of hanging
  - **Subscriber:** a separate connection with default retry settings, because a subscribed connection can't run normal commands
  - Handle the `error` event on both, or a dropped connection can crash the API. Log state changes, not every retry
  - Close both in `onModuleDestroy`
- [x] Prefix every key with `cos:`

**Other changes**

- [x] `health.controller.ts`: add `redis: "up" | "down" | "off"` to `/ready`. **Still return 200 when Redis is down**, or a Redis problem takes the whole API offline
- [x] `main.ts`: `app.enableShutdownHooks()`, and the production check for `REDIS_URL`
- [x] `.env.example`: update the Redis comment and add `REDIS_PASSWORD`
- [x] `docker-compose.yml`, `redis` service:
  - The port is open on all interfaces with no password. Change it to `127.0.0.1:6379:6379`
  - Command: `redis-server --appendonly yes --maxmemory 256mb --maxmemory-policy noeviction --requirepass ${REDIS_PASSWORD:?set REDIS_PASSWORD}`
  - Add a volume for `/data`
  - Make the health check log in (set `REDISCLI_AUTH`)
- [x] Both compose files: `REDIS_URL: redis://:${REDIS_PASSWORD}@redis:6379`. Use a hex password (`openssl rand -hex 32`) so it needs no URL escaping

`noeviction` is deliberate: Redis must not silently drop login codes or queued jobs. Every cache key therefore needs an expiry.

**Done when:** the API starts with Redis up, with Redis stopped, and with no `REDIS_URL` in development.

---

## Phase 2: Real-time updates

### 2.1 Signals

```ts
type Signal = { type: "queue" | "appointments" | "patients" | "org"; chamberId?: string };
```

| Topic | Who listens |
|---|---|
| `chamber:<id>` | Everyone viewing that chamber, and its waiting-room screen |
| `user:<id>` | One doctor. Needed because appointments and patients can have no chamber |
| `all` | Everyone. For Super Admin switches |

### 2.2 API

**New files in `apps/api/src/realtime/`**

- [x] `realtime.service.ts`
  - `publish(topics, type)`: delivers locally at once, and sends to the Redis channel `cos:signals`
  - Include a random per-process ID in the message, so a server ignores its own copy. Don't use `INSTANCE_ID`: it falls back to the same value everywhere
  - `stream(topics)`: an RxJS Observable that cleans up when the device disconnects
- [x] `realtime.controller.ts`: `@Sse() GET /events?chamberId=`
  - Same guards and roles as `QueueController`, plus `assertChamberAccess`
  - Listens to `chamber:<id>`, `user:<me>` and `all`
- [x] In `QueueScreenController`: `@Sse(":key/events")`. No login, listens to its chamber, and forwards **only** `queue`

**Both streams**

- [x] Send `ready` on connect and `ping` every 25 seconds
- [x] End after 15 minutes. The device reconnects, so disabled users, removed chamber access and replaced screen links are checked again
- [x] End open streams on shutdown, so deploys don't hang

### 2.3 Where to publish

| File | After | Signals |
|---|---|---|
| `queue/queue.service.ts` | `create`, `update`, `call` | `queue`, `appointments` |
| | `move`, `saveOrder`, `pause`, `resume`, `saveSetup` | `queue` |
| | `renewScreenKey` | `queue` |
| `appointments/appointments.module.ts` | `book`, `change`, `fromPrescription` | `appointments`, and `queue` (its board lists today's bookings) |
| `patients/patients.module.ts` | `create`, `update` | `patients`; `update` also `queue` and `appointments`, which show the name |
| `sync/sync.module.ts` | Each applied op in `push` | By op type, once per chamber per push |
| `org/org.module.ts` | Each `orgSetting.upsert` | `org` to `all` |

- **Appointments:** publish to the chamber *and* `user:<doctorId>`. If the chamber changed, publish to the old one too.
- **Patients with no chamber:** publish to the owner doctor and that doctor's chambers.
- **Prescriptions need no separate call:** saving one, directly or through sync, goes through `fromPrescription`.
- **Sync is easy to miss:** it writes to the queue without using `QueueService`.

### 2.4 Doctor app

- [x] New `src/lib/realtime.ts`: one stream per tab, for the active chamber
  - Use `fetch` and read the response body. `EventSource` can't send the `Authorization` header
  - Messages can be split across chunks: keep the incomplete part for the next chunk
  - Reconnect after 1s, 2s, 4s… up to 30s, with some randomness so devices don't all return together
  - Treat 60 seconds without data as disconnected
  - On `ready`, reload everything: signals may have been missed
  - Group signals within 150 ms into one reload
  - On 401, make one normal API call and let `request()` handle the sign-out
- [x] Update the screens. Keep polling as the backup:

| Screen | Signal | Polling, connected | Polling, disconnected |
|---|---|---|---|
| `queue/store.ts` | `queue` → `refreshQueue()` | 30s | 4s (as now) |
| `appointments/AppointmentsPage.tsx` | `appointments` → `load()` | 60s | 15s (as now) |
| `patients/PatientsPage.tsx` | `patients` → see below | none | none |
| `components/AppShell.tsx`, `PharmaSpotlight.tsx` | `org` → `loadOrgPublic()` | 60s | 15s (now 2s) |
| `queue/ScreenPage.tsx` | `queue` → `pull()` | 30s | 3s (as now) |
| `pages/WorkbenchPage.tsx` | `queue` → `refreshQueue()` | 30s | 8s (as now) |
| `editor/visit/PatientDrawer.tsx` | `queue` → `pull()` | 30s | 8s (as now) |

- **Patient list:** on page 1, reload quietly. If "Show more" was used, show a "List changed · Refresh" button instead, so the doctor keeps their place.
- **Waiting-room screen:** no login is needed, so plain `EventSource` works. Use a named `ready` listener and the same 60-second check.
- **Don't close the stream in hidden tabs:** the doctor's computer reads calls aloud from the background.

### 2.5 Assistant app

- [x] `apps/web-assistant/src/main.js`: same stream client in plain JS. Follow the `#chamber` selection and reconnect when it changes. `queue` → `refreshQueue()`
- [x] Polling: 30s connected, 10s disconnected (as now)
- [x] Never redraw over a form the assistant is typing in

### 2.6 Proxy

NestJS sends `X-Accel-Buffering: no`, and the 25-second ping is inside nginx's 60-second timeout, so the current config should work. Confirm it through nginx:

```bash
curl -N -H "Authorization: Bearer $TOKEN" "http://localhost:8080/events?chamberId=$CHAMBER"   # use your nginx port
```

**Turn on HTTP/2 where HTTPS ends.** Over HTTP/1.1 browsers allow about 6 connections per server, so several open tabs could block normal requests.

### 2.7 Checks

- [x] Assistant adds a patient: doctor and screen update in about 1 second
- [ ] Doctor calls next: assistant updates (tested), and the call is read aloud **once** (listen on a real screen)
- [x] Book and move an appointment on one device: the other updates
- [x] Edit a patient's name: the list and the queue update
- [ ] Make changes offline on desktop, reconnect: other devices update after the sync (tested through the API, not yet in the desktop app)
- [x] Stop Redis, change the queue: it saves, and devices update
- [x] Restart the API: devices reconnect by themselves
- [x] A user from another clinic gets 403 on `/events`
- [x] Two API servers, one device on each: signals cross over

  ```bash
  API_PORT=3001 npm run start:prod
  API_PORT=3002 npm run start:prod    # second terminal
  ```

- [x] Automated tests: chunk parsing, message grouping, ignoring own messages, topic choice

---

## Phase 3: Login codes and rate limits

### 3.1 OTP in Redis

Today `OtpService` keeps codes in a `Map`: a restart loses them, and with two servers a valid code can fail.

> **Security trap:** `verify()` becomes async. `auth.service.ts:97` has `if (!this.otp.verify(...))`. Without `await`, a Promise is always truthy, so **any code would log in**. Change it to `if (!(await this.otp.verify(...)))` and add a test that a wrong code is rejected.

| Key | Holds | Expires |
|---|---|---|
| `cos:otp:code:<phone>` | HMAC of the code, and the log ID | `AUTH_OTP_TTL_SEC` |
| `cos:otp:tries:<phone>` | Wrong attempts | Same as the code |
| `cos:otp:sends:<phone>` | Codes sent | `AUTH_OTP_WINDOW_SEC` |
| `cos:otp:wait:<phone>` | 30-second wait | 30s, set with `NX` before sending |

- [x] Put storage behind an interface: Redis, or memory when `REDIS_URL` is not set
- [x] Set each counter's expiry atomically with `INCR` (small Lua script), so no counter lasts forever
- [x] Accept a code only if this request's `DEL` returned 1, so it works once
- [x] A new code resets the wrong-attempt counter, as now
- [x] Keep the demo-code behaviour, including "only after a request"

### 3.2 Rate limits

- [x] Make `takeToken` in `common/rate-limit.ts` async with Redis, falling back to the current `Map`. **Add `await` at both callers** (`medicines.controller.ts`, `prescriptions.module.ts`)
- [x] Do the same for `enforceLimit` and its callers from Phase 0.3

| Endpoint | Starting limit |
|---|---|
| `/auth/login` | 10 per account and 100 per IP, per 15 min |
| `/auth/otp/request` | 30 per IP per 15 min, plus the per-phone limits |
| `/auth/register-*` | 20 per IP per hour |
| Medicine search, Rx verification | As now (90 and 30 per minute) |

A whole clinic often shares one IP address, so keep the per-IP limits loose.

**Checks:** request a code, restart the API, log in with it · wrong code fails · a used code fails · request on server 1 and log in on server 2 · stop Redis: password login works, OTP gives a clear 503.

### 3.3 Payment retry (needs no Redis)

If the SSLCommerz validation call fails, `billing-checkout.service.ts` leaves the payment `PENDING` and nothing retries it: a clinic can pay and stay locked out.

- [x] Every few minutes, validate again the `PENDING` payments that have a `valId`, through the existing `settle` path. It already claims a payment only once
- [x] For payments with no `valId`, ask SSLCommerz by transaction ID
- [x] Stop after a set age, mark for review, and alert an admin
- [x] PostgreSQL is the list of work. Phase 6 may move the timer to BullMQ, but keep this sweep as the backup

### 3.4 Subscription signal

`/org/public` depends on the clinic's plan, not only on org controls. With slower polling, a newly paid clinic would wait up to a minute.

- [x] Add the topic `clinic:<id>`, and have `/events` listen to it
- [x] Publish `org` to it after activation, plan change, cancellation and expiry

### 3.5 SMS cost cap

- [x] Daily count of SMS sent, with an alert at a set level and a hard limit above it
- [x] When the limit is reached, password login keeps working

### 3.6 Subscription cache

Normal signed-in requests read the subscription from PostgreSQL, and expire old ones first.

- [x] Key `cos:sub:<clinicId>`, 30–60 seconds, and never past `currentPeriodEnd`
- [x] Delete it on every payment, plan change, cancellation and expiry
- [x] Without Redis, read PostgreSQL as now

---

## Phase 4: Refresh tokens and sessions (built 2026-12-28)

The first design is below; "Different from the plan" at the top says what changed.

- **Access token:** 15 minutes, contains `sub`, `role`, `sid`
- **Refresh token:** 256-bit random value, 30 days, replaced on every use, only its SHA-256 stored

```prisma
model Session {
  id           String    @id @default(uuid())
  userId       String    @map("user_id")
  tokenHash    String    @unique @map("token_hash")
  previousHash String?   @map("previous_hash")
  rotatedAt    DateTime? @map("rotated_at")
  deviceName   String?   @map("device_name")
  createdAt    DateTime  @default(now()) @map("created_at")
  lastUsedAt   DateTime  @default(now()) @map("last_used_at")
  expiresAt    DateTime  @map("expires_at")
  revokedAt    DateTime? @map("revoked_at")
  user         User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([previousHash])
  @@map("sessions")
}
```

**API**

- [x] `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`
- [x] Rotate with one conditional update, so two requests can't both succeed
- [x] Old token reused within 30 seconds: ask the client to retry with the current token. Later than that: treat it as stolen and revoke the session
- [x] `JwtStrategy` checks the session. It already reads the user from PostgreSQL on every request, so start there; add `cos:revoked:<sid>` in Redis only if that becomes slow
- [x] Changing a password or disabling a user revokes all their sessions
- [x] End that session's open SSE streams on logout

**Apps**

- [x] **Web:** refresh token in an `httpOnly`, `Secure`, `SameSite` cookie limited to the refresh and logout routes
- [x] **Works with any domain:** each web app calls the API through its own address (`/api`, passed on by nginx), so the cookie is always first-party. Build with `VITE_API_URL=/api`. Development already works this way
- [x] **Desktop:** Electron `safeStorage` through the main process, because pages can load from local files
- [x] One shared refresh across tabs (`navigator.locks`), used by `request()`, `sync/engine.ts` and the SSE client
- [x] On 401: refresh once, retry once. Sign out only when the server rejects the refresh token, never on a network error
- [x] Update doctor, assistant, admin and desktop

- [ ] Remove support for old tokens (below)

**Rollout:** first release accepts old 7-day tokens and issues new ones. Remove support for old tokens at least 7 days later.

---

## Phase 5: Caching (after delivery)

- [x] Start with the org controls row (`org.controls.v1`): `/org/public` and every write request read it
- [x] Key `cos:org:controls`, 30-second expiry. Delete it after each write in `org.module.ts`, then publish the `org` signal
- [x] Cache only the shared row, not the `/org/public` answer, which depends on the user's plan
- [ ] Measure before adding more. Medicine search is the next candidate

- [x] **Online status:** `cos:online:<userId>`, renewed by the SSE ping, expires by itself
- [x] **"Present today" stays in PostgreSQL**, but give it its own table. All chambers share one JSON row, so two saves at once can lose one (`chambers.module.ts`)

**Don't cache:** the queue, appointments, patients or prescriptions. They must be current, and patient data should stay out of Redis.

## Phase 6: Background jobs (after delivery)

- [x] `npm install bullmq`. Its worker needs its own connection with `maxRetriesPerRequest: null`
- [x] Prescription share messages: 3–5 attempts with increasing waits
- [x] OTP messages: 2 quick attempts, and drop the job once the code expires. Delete finished jobs, because they contain the code
- [x] `/auth/otp/request` currently returns the delivery result and writes it to `OtpDeliveryLog`. The worker must update that log instead
- [x] (kept its timer, with a Redis lock so one server runs it) Move the medicine register sync (`dgda-sync.service.ts`) to a scheduled job. With two servers, its timer runs on both
- [ ] Appointment and subscription renewal reminders
- [x] Show failed jobs to admins

**Files are separate:** sponsor images are on the server's disk. Two servers need shared or object storage.

---

## 5. Before each PR

- [ ] `cd apps/api && npm run typecheck && npm test && npm run build`
- [ ] `cd apps/web-doctor && npm test && npm run build`
- [ ] `cd apps/web-assistant && npm run build` (when changed)
- [ ] `python3 scripts/sync-developer-doc.py --check`
- [ ] Update `docs/DEVELOPER.md`, `docs/SCALE.md` and `docs/LOCAL_SETUP.md` for Redis

## 6. Undoing it

- **Real-time:** add `REALTIME_ENABLED=0`, which makes `/events` return 503. Apps then poll as they do today
- **OTP and rate limits:** revert the PR. Nothing in PostgreSQL changes
- **Sessions:** keep the old login path until the rollout period ends

## 7. Decisions needed

1. **How many API servers on Dec 31?** One is enough to start. Two makes Phase 3 essential.
2. **Where will Redis run?** Recommended: the same private network as the API, never public.
3. **Will the web apps and API share a domain?** Undecided (2026-12-28), and no longer blocking: Phase 4 uses `/api` on each app's own address, which works either way.
4. **Reminders (Phase 6):** who gets them, when, by SMS or WhatsApp, and who pays? They message real patients, so nothing is sent until this is decided.
