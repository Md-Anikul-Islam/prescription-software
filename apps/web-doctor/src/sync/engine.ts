/**
 * Doctor React sync client — same outbox contract as clinical-os-doctor/sync-engine.js
 * (JWT push/pull, encrypted SQLite outbox via Electron preload when present).
 */

import { clearAuth, getSession } from "../api/client";
import { applyPullToEhr, hydrateEhr } from "../lib/ehr";
import { recordError } from "../lib/errorJournal";
import { getOrgPublicCached } from "../lib/orgControls";
import { afterPush, claimOps, opsFor, type OutboxOp } from "./outboxRules";

const OUTBOX_KEY = "clinicalos.sync.outbox.v1";
const META_KEY = "clinicalos.sync.meta.v1";
const CONFLICTS_KEY = "clinicalos.sync.conflicts.v1";
const MAX_ATTEMPTS = 8;

export type SyncOp = OutboxOp;

export type SyncStatus = {
  state: "offline" | "syncing" | "online" | "error";
  pendingOps: number;
  lastSyncedAt: string | null;
  lastPullAt: string | null;
  lastError: string | null;
  lastConflicts: number;
  message: string;
  apiReachable: boolean;
};

type Listener = (s: SyncStatus) => void;

const listeners = new Set<Listener>();
let outboxCache: SyncOp[] | null = null;
let outboxHydrated = false;
/** Ops enqueued while desktop SQLite hydrate is in flight — merged at the end. */
let hydrateBuffer: SyncOp[] = [];
let hydrateInFlight: Promise<SyncOp[]> | null = null;
let flushing = false;
let started = false;
let intervalId: number | null = null;

let status: SyncStatus = {
  state: "offline",
  pendingOps: 0,
  lastSyncedAt: null,
  lastPullAt: null,
  lastError: null,
  lastConflicts: 0,
  message: "Starting sync…",
  apiReachable: false,
};

function apiBase(): string {
  if (typeof window !== "undefined" && window.CLINICAL_OS_API_URL) {
    return String(window.CLINICAL_OS_API_URL).replace(/\/$/, "");
  }
  if (import.meta.env.DEV) return "/api";
  if (import.meta.env.VITE_API_URL) {
    return String(import.meta.env.VITE_API_URL).replace(/\/$/, "");
  }
  return "http://127.0.0.1:3001";
}

function hasDesktopDb() {
  return !!(window.clinicalOSDesktop && window.clinicalOSDesktop.localDbGetOutbox);
}

function authToken() {
  // Doctor sync only — never fall back to admin token (wrong actor on push).
  return (
    localStorage.getItem("cos.sync.token") ||
    localStorage.getItem("cos.doctor.token") ||
    ""
  );
}

function authHeaders(): Record<string, string> {
  const token = authToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function uuid() {
  return crypto.randomUUID?.() || `op-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadOutbox(): SyncOp[] {
  if (outboxCache) return outboxCache.slice();
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]") as SyncOp[];
  } catch {
    return [];
  }
}

function saveOutbox(items: SyncOp[]) {
  outboxCache = items.slice();
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch {
    /* ignore */
  }
  if (hasDesktopDb()) {
    void window.clinicalOSDesktop!.localDbSetOutbox(
      items.map((op) => ({
        id: op.id,
        payload: JSON.stringify(op),
        createdAt: op.createdAt,
      }))
    );
  }
}

function mergeOutboxById(...lists: SyncOp[][]): SyncOp[] {
  const byId = new Map<string, SyncOp>();
  for (const list of lists) {
    for (const op of list) {
      const prev = byId.get(op.id);
      if (!prev || String(op.createdAt) >= String(prev.createdAt)) byId.set(op.id, op);
    }
  }
  return [...byId.values()].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

async function hydrateOutbox(): Promise<SyncOp[]> {
  if (outboxHydrated) return loadOutbox();
  if (hydrateInFlight) return hydrateInFlight;

  hydrateInFlight = (async () => {
    const before = loadOutbox();
    let fromDesktop: SyncOp[] = [];
    if (hasDesktopDb()) {
      try {
        const rows = await window.clinicalOSDesktop!.localDbGetOutbox();
        fromDesktop = (rows || []).map((r) => {
          try {
            return JSON.parse(r.payload) as SyncOp;
          } catch {
            return {
              id: r.id,
              type: "unknown",
              payload: { raw: r.payload },
              createdAt: r.createdAt,
            };
          }
        });
      } catch (err) {
        console.warn("Outbox hydrate failed", err);
      }
    }
    // Re-read live cache + hydrateBuffer after the async gap so enqueues are not lost.
    const merged = claimOps(mergeOutboxById(fromDesktop, before, loadOutbox(), hydrateBuffer), signedInDoctor());
    hydrateBuffer = [];
    outboxHydrated = true;
    hydrateInFlight = null;
    saveOutbox(merged);
    return merged.slice();
  })();

  return hydrateInFlight;
}

const signedInDoctor = () => getSession()?.doctor?.id;

/** The signed-in doctor's waiting ops. Another doctor's stay in the outbox until they sign in. */
const myOps = () => opsFor(loadOutbox(), signedInDoctor());

function loadMeta(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) || "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}

function saveMeta(meta: Record<string, unknown>) {
  localStorage.setItem(META_KEY, JSON.stringify(meta));
  void window.clinicalOSDesktop?.localDbSet?.(META_KEY, JSON.stringify(meta));
}

async function hydrateMeta() {
  if (window.clinicalOSDesktop?.localDbGet) {
    try {
      const raw = await window.clinicalOSDesktop.localDbGet(META_KEY);
      if (raw) localStorage.setItem(META_KEY, raw);
    } catch {
      /* ignore */
    }
  }
  return loadMeta();
}

function loadConflicts(): Array<Record<string, unknown>> {
  try {
    return JSON.parse(localStorage.getItem(CONFLICTS_KEY) || "[]") as Array<
      Record<string, unknown>
    >;
  } catch {
    return [];
  }
}

function saveConflicts(rows: Array<Record<string, unknown>>) {
  const trimmed = rows.slice(0, 40);
  localStorage.setItem(CONFLICTS_KEY, JSON.stringify(trimmed));
  void window.clinicalOSDesktop?.localDbSet?.(CONFLICTS_KEY, JSON.stringify(trimmed));
}

function rememberConflicts(rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  saveConflicts([
    ...rows.map((c) => ({ ...c, seenAt: new Date().toISOString() })),
    ...loadConflicts(),
  ]);
}

function emit() {
  status.pendingOps = myOps().length;
  const meta = loadMeta();
  if (typeof meta.lastSyncedAt === "string") status.lastSyncedAt = meta.lastSyncedAt;
  if (typeof meta.lastPullAt === "string") status.lastPullAt = meta.lastPullAt;
  status.lastConflicts = loadConflicts().filter(
    (c) => c.resolution === "server_wins" || c.resolution === "dead_letter"
  ).length;
  listeners.forEach((fn) => {
    try {
      fn({ ...status });
    } catch {
      /* ignore */
    }
  });
  void window.clinicalOSDesktop?.reportSyncStatus?.({
    state: status.state,
    pendingOps: status.pendingOps,
    lastSyncedAt: status.lastSyncedAt,
    message: status.message,
  });
}

export function getStatus(): SyncStatus {
  status.pendingOps = myOps().length;
  return { ...status };
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  fn(getStatus());
  return () => listeners.delete(fn);
}

/** True when this prescription is still waiting in the outbox to reach the server. */
export function pendingPrescriptionSign(id: string): boolean {
  if (!id) return false;
  return loadOutbox().some((op) => op.type === "prescription.sign" && String(op.payload?.id || "") === id);
}

export function enqueue(type: string, payload: Record<string, unknown>): string {
  return enqueueMany([{ type, payload }])[0];
}

/** Queues several ops at once, so they go out in one push. */
export function enqueueMany(list: { type: string; payload: Record<string, unknown> }[]): string[] {
  const now = new Date().toISOString();
  const doctorId = signedInDoctor();
  const ops = list.map(
    ({ type, payload }): SyncOp => ({
      id: uuid(),
      type,
      payload: { ...payload, updatedAt: payload.updatedAt || now },
      createdAt: now,
      attempts: 0,
      ...(doctorId ? { doctorId } : {}),
    })
  );
  // While desktop hydrate is async, buffer so the merge pass cannot drop this op.
  if (!outboxHydrated || hydrateInFlight) {
    hydrateBuffer.push(...ops);
  }
  saveOutbox([...loadOutbox(), ...ops]);
  const waiting = myOps().length;
  status.message =
    status.state === "online"
      ? `Queued ${waiting} pending — syncing…`
      : `Offline · ${waiting} pending`;
  emit();
  if (outboxHydrated && status.apiReachable && authToken()) void flush();
  else if (!outboxHydrated) void hydrateOutbox().then(() => {
    if (status.apiReachable && authToken()) void flush();
  });
  return ops.map((op) => op.id);
}

export function isAuthError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || "");
  return /session expired|sync auth expired|unauthorized|401/i.test(msg);
}

export function isNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (isAuthError(err)) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const e = err as { name?: string; message?: string };
  const msg = String(e.message || err);
  return (
    e.name === "TypeError" ||
    e.name === "AbortError" ||
    /failed to fetch|networkerror|network request failed|load failed|aborted|timeout|offline/i.test(
      msg
    )
  );
}

async function probe(): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    status.apiReachable = false;
    return false;
  }
  try {
    const res = await fetch(`${apiBase()}/health`, { signal: AbortSignal.timeout(2500) });
    status.apiReachable = res.ok;
    return res.ok;
  } catch {
    status.apiReachable = false;
    return false;
  }
}

async function pull(depth = 0): Promise<{
  pulled: boolean;
  reason?: string;
  error?: string;
  merged?: number;
  cursor?: string;
}> {
  if (!(await probe())) {
    status.state = "offline";
    status.message = `Offline · ${myOps().length} pending`;
    emit();
    return { pulled: false, reason: "offline" };
  }
  if (!authToken()) return { pulled: false, reason: "no-token" };

  status.state = "syncing";
  status.message = "Pulling server changes…";
  emit();

  const meta = loadMeta();
  const since = String(meta.pullCursor || meta.lastPullAt || "");
  const qs = since ? `?since=${encodeURIComponent(since)}&take=100` : "?take=100";

  try {
    const res = await fetch(`${apiBase()}/sync/pull${qs}`, { headers: authHeaders() });
    if (res.status === 401) {
      clearAuth();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("cos:auth-expired"));
      }
      throw new Error("Sync auth expired — sign in again");
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(err.message || "Sync pull failed");
    }
    const body = (await res.json()) as {
      cursor?: string;
      serverTime?: string;
      hasMore?: boolean;
      patients?: Array<Record<string, unknown>>;
      prescriptions?: Array<Record<string, unknown>>;
      queue?: Array<Record<string, unknown>>;
      conflicts?: Array<Record<string, unknown>>;
    };

    const pendingKeys = new Set<string>();
    loadOutbox().forEach((op) => {
      const p = op.payload || {};
      if (op.type === "patient.upsert" && p.id) pendingKeys.add(`patient:${p.id}`);
      if (op.type === "queue.upsert" && p.id) pendingKeys.add(`queue:${p.id}`);
      if (op.type === "prescription.sign" && p.id) pendingKeys.add(`rx:${p.id}`);
    });

    await hydrateEhr();
    const applied = applyPullToEhr(body, pendingKeys);
    if (body.conflicts?.length) rememberConflicts(body.conflicts);
    if (applied.conflicts.length) rememberConflicts(applied.conflicts);

    const merged = applied.merged;
    const now = body.cursor || body.serverTime || new Date().toISOString();
    saveMeta({
      ...meta,
      lastPullAt: now,
      pullCursor: now,
      lastPullMerged: merged,
      lastPullSkipped: applied.skippedPending,
    });
    status.lastPullAt = now;
    status.state = "online";
    status.message =
      merged || applied.skippedPending
        ? `Online · pulled ${merged} (skipped ${applied.skippedPending} pending)`
        : "Online · synced";
    status.lastError = null;
    emit();
    if (body.hasMore && depth < 5) {
      const again = await pull(depth + 1);
      return {
        pulled: true,
        merged: merged + (again.merged || 0),
        cursor: again.cursor || now,
      };
    }
    return { pulled: true, merged, cursor: now };
  } catch (err) {
    status.lastError = err instanceof Error ? err.message : String(err);
    status.state = status.apiReachable ? "online" : "offline";
    status.message = `Pull failed · ${status.lastError}`;
    emit();
    return { pulled: false, error: status.lastError ?? undefined };
  }
}

export async function flush(): Promise<{
  flushed: number;
  remaining: number;
  deferred?: boolean;
  error?: string;
  conflicts?: unknown[];
  pull?: Awaited<ReturnType<typeof pull>>;
}> {
  if (flushing) {
    return { flushed: 0, remaining: myOps().length, deferred: true };
  }
  flushing = true;
  try {
    await hydrateOutbox();
    await hydrateMeta();
    const owner = signedInDoctor();
    const items = myOps();

    if (!items.length) {
      const pullResult = await pull();
      if (!status.lastError && pullResult.pulled) {
        status.state = "online";
        status.message = status.message || "Online · synced";
      }
      emit();
      return { flushed: 0, remaining: 0, pull: pullResult };
    }

    if (!(await probe())) {
      status.state = "offline";
      status.message = `Offline · ${items.length} pending`;
      emit();
      return { flushed: 0, remaining: items.length };
    }

    if (!authToken()) {
      status.state = "online";
      status.message = `Online · ${items.length} pending (sign in to sync)`;
      status.lastError = "JWT required for sync push";
      emit();
      return { flushed: 0, remaining: items.length, error: status.lastError ?? undefined };
    }

    // Another doctor signed in while we waited: these ops are not theirs to send.
    if (signedInDoctor() !== owner) return { flushed: 0, remaining: myOps().length, deferred: true };

    if (getOrgPublicCached().features.syncPush === false) {
      status.state = "online";
      status.message = `Online · push locked · ${items.length} pending`;
      status.lastError = "Sync push locked by Super Admin";
      emit();
      return { flushed: 0, remaining: items.length, error: status.lastError ?? undefined };
    }

    status.state = "syncing";
    status.message = `Syncing ${items.length} op(s)…`;
    emit();

    // Server DTO only needs id/type/payload/createdAt — strip local retry fields.
    const wireOps = items.map(({ id, type, payload, createdAt }) => ({
      id,
      type,
      payload,
      createdAt,
    }));

    const res = await fetch(`${apiBase()}/sync/push`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ ops: wireOps }),
    });
    if (res.status === 401) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("cos:auth-expired"));
      }
      throw new Error("Sync auth expired — sign in again");
    }
    if (res.status === 503) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      status.state = "online";
      status.message = `Online · push locked · ${items.length} pending`;
      status.lastError = err.message || "Sync push locked";
      emit();
      return { flushed: 0, remaining: items.length, error: status.lastError ?? undefined };
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(err.message || "Sync push failed");
    }

    const body = (await res.json()) as {
      ackedIds?: string[];
      errors?: Array<{ id: string; message: string }>;
      conflicts?: Array<Record<string, unknown>>;
      serverTime?: string;
    };
    const acked = new Set(body.ackedIds || []);
    const failedMap = new Map((body.errors || []).map((e) => [e.id, e.message]));

    // Read the outbox again: ops added while the push was running must stay.
    const after = afterPush(loadOutbox(), new Set(items.map((op) => op.id)), acked, failedMap, MAX_ATTEMPTS);
    const dead = after.dead.map((op) => ({
      opId: op.id,
      type: op.type,
      reason: op.lastError || "Exceeded max sync attempts",
      resolution: "dead_letter",
    }));

    if (dead.length) rememberConflicts(dead);
    if (body.conflicts?.length) rememberConflicts(body.conflicts);
    saveOutbox(after.remaining);
    const remaining = myOps();

    const now = body.serverTime || new Date().toISOString();
    saveMeta({
      ...loadMeta(),
      lastSyncedAt: now,
      lastAckCount: acked.size,
      lastConflictCount: (body.conflicts || []).length,
    });
    status.lastSyncedAt = now;
    status.lastError = body.errors?.[0]?.message || null;
    status.state = "online";
    status.message = remaining.length
      ? `Online · ${remaining.length} pending (retry)`
      : body.conflicts?.length
        ? `Online · synced (${body.conflicts.length} conflict note(s))`
        : "Online · synced";
    emit();

    const pullResult = await pull();
    return {
      flushed: acked.size,
      remaining: remaining.length,
      conflicts: body.conflicts || [],
      pull: pullResult,
    };
  } catch (err) {
    const items = myOps();
    const msg = err instanceof Error ? err.message : String(err);
    status.lastError = msg;
    if (isAuthError(err)) {
      status.state = "online";
      status.message = `Sign in required · ${items.length} pending`;
    } else if (isNetworkError(err)) {
      status.state = "offline";
      status.message = `Offline · ${items.length} pending`;
    } else {
      status.state = "error";
      status.message = `Sync failed · ${items.length} pending`;
    }
    recordError({
      source: "sync",
      message: status.lastError,
      method: "POST",
      path: "/sync/push",
    });
    emit();
    return { flushed: 0, remaining: items.length, error: status.lastError ?? undefined };
  } finally {
    flushing = false;
  }
}

export function listConflicts(): Array<Record<string, unknown>> {
  return loadConflicts();
}

export function clearConflicts() {
  saveConflicts([]);
  emit();
}

export function acknowledgeConflict(opId: string) {
  saveConflicts(loadConflicts().filter((c) => String(c.opId || c.entityId) !== opId));
  emit();
}

export function labelForChip(s?: SyncStatus): string {
  const st = s || getStatus();
  if (st.state === "syncing") return `Saving… · ${st.pendingOps}`;
  if (st.state === "online" && st.pendingOps === 0) {
    return st.lastConflicts
      ? `Online · ${st.lastConflicts} need review`
      : "Online · all saved";
  }
  if (st.state === "online") return `Online · ${st.pendingOps} waiting to sync`;
  return st.pendingOps ? `Offline · ${st.pendingOps} waiting to sync` : "Offline";
}

export function start(intervalMs = 8000): () => void {
  if (started) {
    return () => {
      if (intervalId != null) window.clearInterval(intervalId);
      started = false;
    };
  }
  started = true;
  // Await hydrate before first flush so SQLite cannot race past in-memory enqueue.
  void Promise.all([hydrateOutbox(), hydrateMeta()]).then(() => flush());
  intervalId = window.setInterval(() => {
    if (!outboxHydrated) return;
    void flush();
  }, intervalMs);
  const onOnline = () => void flush();
  const onOffline = () => {
    status.state = "offline";
    status.apiReachable = false;
    status.message = `Offline · ${myOps().length} pending`;
    emit();
  };
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  return () => {
    if (intervalId != null) window.clearInterval(intervalId);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    started = false;
  };
}
