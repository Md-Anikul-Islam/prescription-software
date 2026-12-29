/**
 * The doctor's own terms, usual doses, medicine use and editor prefs, kept in
 * step across their computers (C-03, C-04). Same pattern as groups/store.ts:
 * every change lands in memory and IndexedDB at once, then goes out through
 * the sync outbox (`doctorItem.put|delete|used`); other computers' changes
 * come in with `GET /doctors/me/items?since=<rev>`.
 *
 * The first time a doctor signs in after this change, what the editor kept
 * on this computer before (recent terms, last doses, medicine use, layout)
 * is moved in, so nothing a doctor built up is lost.
 */

import { useSyncExternalStore } from "react";
import { request } from "../api/client";
import { readLegacyUsage } from "../catalog/medicineDb";
import { enqueue, enqueueMany } from "../sync/engine";
import { idbOk, openDoctorDb, reqDone, txDone } from "./db";
import { addUse, labelKey, mergeItem, rankItems, type DoctorItem, type ItemKind } from "./itemRules";

export type { DoctorItem, ItemKind };

const PULL_MS = 5 * 60 * 1000;
const MIGRATED_PREFIX = "cos.doctorItems.migrated.";

let doctorId = "";
let items = new Map<string, DoctorItem>();
let rev = 0;
let ready = false;
let version = 0;
let timer: number | null = null;
let pulling: Promise<void> | null = null;
let readyWaiters: (() => void)[] = [];
const listeners = new Set<() => void>();

const id = (kind: ItemKind, key: string) => `${kind}\u0001${key}`;

function emit() {
  version++;
  listeners.forEach((l) => l());
}

// ---------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------

async function idbWrite(list: DoctorItem[], meta?: { rev: number }) {
  if (!idbOk() || !doctorId) return;
  const db = await openDoctorDb(doctorId);
  const tx = db.transaction(["items", "meta"], "readwrite");
  for (const it of list) {
    if (it.deleted) tx.objectStore("items").delete(id(it.kind, it.key));
    else tx.objectStore("items").put({ ...it, id: id(it.kind, it.key) });
  }
  if (meta) tx.objectStore("meta").put({ name: "items", rev: meta.rev });
  await txDone(tx);
}

const persist = (it: DoctorItem) => void idbWrite([it]).catch(() => undefined);

async function idbLoad(): Promise<{ list: DoctorItem[]; rev: number }> {
  if (!idbOk()) return { list: [], rev: 0 };
  const db = await openDoctorDb(doctorId);
  const tx = db.transaction(["items", "meta"], "readonly");
  const [list, meta] = await Promise.all([
    reqDone<(DoctorItem & { id: string })[]>(tx.objectStore("items").getAll()),
    reqDone<{ rev: number } | undefined>(tx.objectStore("meta").get("items")),
  ]);
  return { list: list.map(({ id: _id, ...it }) => it), rev: meta?.rev ?? 0 };
}

// ---------------------------------------------------------------------------
// Pull
// ---------------------------------------------------------------------------

type ServerPage = { rev: number; hasMore: boolean; items: DoctorItem[] };

let pullAgain: Promise<void> | null = null;

/** Pulls again after the current pull, so a change received during it is not missed. */
export function pullItemsAfterChange(): Promise<void> {
  if (!pulling) return pullItems();
  if (!pullAgain) {
    pullAgain = pulling
      .catch(() => undefined)
      .then(() => {
        pullAgain = null;
        return pullItems();
      });
  }
  return pullAgain;
}

export function pullItems(): Promise<void> {
  if (!doctorId) return Promise.resolve();
  if (pulling) return pulling;
  const forDoctor = doctorId;
  pulling = (async () => {
    try {
      for (let page = 0; page < 20; page++) {
        const res = await request<ServerPage>(`/doctors/me/items?since=${rev}`);
        if (forDoctor !== doctorId) return;
        const changed: DoctorItem[] = [];
        for (const s of res.items) {
          const k = id(s.kind, s.key);
          const next = mergeItem(items.get(k), s);
          if (next) items.set(k, next);
          else items.delete(k);
          changed.push(next ?? { ...s, deleted: true });
        }
        rev = Math.max(rev, res.rev);
        await idbWrite(changed, { rev }).catch(() => undefined);
        if (changed.length) emit();
        if (!res.hasMore) break;
      }
    } catch {
      // Offline or signed out: the local copy stays usable.
    } finally {
      pulling = null;
    }
  })();
  return pulling;
}

// ---------------------------------------------------------------------------
// Moving older, this-computer-only data in (once per doctor)
// ---------------------------------------------------------------------------

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function migrateLocal() {
  if (localStorage.getItem(MIGRATED_PREFIX + doctorId)) return;
  const now = Date.now();
  const stamp = (msAgo = 0) => new Date(now - msAgo).toISOString();

  // Recent terms per section: "cos.editor.recent.<section>" (newest first).
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith("cos.editor.recent.")) continue;
    const section = k.slice("cos.editor.recent.".length);
    const list = readJson<{ label: string; labelBn?: string; hint?: string }[]>(k) ?? [];
    list.forEach((s, n) => {
      if (s?.label?.trim()) putItem("term", `${section}|${labelKey(s.label)}`, { label: s.label.trim(), labelBn: s.labelBn, hint: s.hint }, { useCount: 1, lastUsedAt: stamp(n * 1000) });
    });
  }
  // Last dose per brand: "cos.editor.rxLastDose.v1".
  const doses = readJson<Record<string, Record<string, string>>>("cos.editor.rxLastDose.v1") ?? {};
  for (const [k, d] of Object.entries(doses)) if (d?.dose) putItem("dose", `b:${k}`, d);
  // Medicine use counts from the medicine database.
  for (const u of await readLegacyUsage().catch(() => [])) {
    putItem("med", u.key, { id: u.id, brand: u.brand, generic: u.generic, strength: u.strength, form: u.form }, { useCount: u.count, lastUsedAt: new Date(u.lastUsed).toISOString() });
  }
  // Editor layout.
  const prefs = readJson<Record<string, unknown>>(`cos.editor.prefs.${doctorId}`);
  if (prefs && !items.has(id("prefs", "editor"))) putItem("prefs", "editor", prefs);
  localStorage.setItem(MIGRATED_PREFIX + doctorId, new Date().toISOString());
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

/** Loads this doctor's items and keeps them in step with the server. Safe to call often. */
export async function startItems(doctor: string): Promise<void> {
  if (!doctor || doctor === doctorId) return;
  doctorId = doctor;
  items = new Map();
  rev = 0;
  ready = false;
  emit();
  try {
    const stored = await idbLoad();
    if (doctor !== doctorId) return;
    for (const it of stored.list) items.set(id(it.kind, it.key), it);
    rev = stored.rev;
  } catch {
    /* no IndexedDB: memory only, filled by the pull */
  }
  await migrateLocal().catch(() => undefined);
  ready = true;
  readyWaiters.forEach((w) => w());
  readyWaiters = [];
  emit();
  void pullItems();
  if (timer == null && typeof window !== "undefined") {
    timer = window.setInterval(() => void pullItems(), PULL_MS);
    window.addEventListener("online", () => void pullItems());
  }
}

/** Resolves once the doctor's items are loaded from this computer. */
export function itemsReady(): Promise<void> {
  return ready ? Promise.resolve() : new Promise((r) => readyWaiters.push(r));
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export function getItem(kind: ItemKind, key: string): DoctorItem | undefined {
  return items.get(id(kind, key));
}

/** Items of a kind (optionally with a key prefix), best first: admin pins, then use count with a half-life plus any admin boost. */
export function listItems(kind: ItemKind, keyPrefix = ""): DoctorItem[] {
  const out: DoctorItem[] = [];
  for (const it of items.values()) {
    if (it.kind === kind && !it.deleted && it.key.startsWith(keyPrefix)) out.push(it);
  }
  return rankItems(out);
}

export function subscribeItems(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

const getVersion = () => version;

/** Re-renders when any doctor item changes; returns a number that changes with them. */
export function useItemsVersion(): number {
  return useSyncExternalStore(subscribeItems, getVersion);
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

/** Saves an item (data changes: last edit wins). `counts` only raises the stored use count. */
export function putItem(kind: ItemKind, key: string, data: Record<string, unknown>, counts: { useCount?: number; lastUsedAt?: string } = {}): void {
  if (!doctorId) return;
  const prev = items.get(id(kind, key));
  const at = new Date().toISOString();
  const it: DoctorItem = {
    ...prev,
    kind,
    key,
    data,
    useCount: Math.max(prev?.useCount ?? 0, counts.useCount ?? 0),
    lastUsedAt: [prev?.lastUsedAt, counts.lastUsedAt].filter(Boolean).sort().pop() ?? null,
    updatedAt: at,
    ...(prev?.adminAdjust ? { adminAdjust: prev.adminAdjust } : {}),
    ...(prev?.pinned ? { pinned: true } : {}),
  };
  items.set(id(kind, key), it);
  persist(it);
  emit();
  enqueue("doctorItem.put", { kind, key, data, updatedAt: at, ...(counts.useCount ? { useCount: it.useCount } : {}), ...(it.lastUsedAt ? { lastUsedAt: it.lastUsedAt } : {}) });
}

/** Saves new data for several items at once (the medicine order on My items). */
export function putData(list: { it: DoctorItem; data: Record<string, unknown> }[]): void {
  if (!doctorId || !list.length) return;
  const at = new Date().toISOString();
  const changed = list.map(({ it, data }) => ({ ...(items.get(id(it.kind, it.key)) ?? it), data, updatedAt: at }));
  for (const it of changed) items.set(id(it.kind, it.key), it);
  void idbWrite(changed).catch(() => undefined);
  emit();
  enqueueMany(changed.map((it) => ({ type: "doctorItem.put", payload: { kind: it.kind, key: it.key, data: it.data, updatedAt: at } })));
}

/** Stops suggesting these items, on all the doctor's computers. */
export function deleteItems(list: Pick<DoctorItem, "kind" | "key">[]): void {
  const gone = list.map((it) => items.get(id(it.kind, it.key))).filter((it): it is DoctorItem => !!it);
  if (!doctorId || !gone.length) return;
  const at = new Date().toISOString();
  for (const it of gone) items.delete(id(it.kind, it.key));
  void idbWrite(gone.map((it) => ({ ...it, deleted: true }))).catch(() => undefined);
  emit();
  enqueueMany(gone.map(({ kind, key }) => ({ type: "doctorItem.delete", payload: { kind, key, updatedAt: at } })));
}

/** Puts deleted items back as they were, with their uses and score (Undo on My items). */
export function restoreItems(list: DoctorItem[]): void {
  if (!doctorId || !list.length) return;
  const at = new Date().toISOString();
  const back = list.map((it) => ({ ...it, updatedAt: at, deleted: undefined }));
  for (const it of back) items.set(id(it.kind, it.key), it);
  void idbWrite(back).catch(() => undefined);
  emit();
  enqueueMany(
    back.map((it) => ({
      type: "doctorItem.put",
      payload: { kind: it.kind, key: it.key, data: it.data, updatedAt: at, useCount: it.useCount, ...(it.lastUsedAt ? { lastUsedAt: it.lastUsedAt } : {}) },
    })),
  );
}

/**
 * One more use of each item (when a prescription is saved): ranks them higher.
 * Creates the new ones, e.g. a term typed for the first time.
 */
export function countUses(uses: { kind: ItemKind; key: string; data: Record<string, unknown> }[]): void {
  if (!doctorId || !uses.length) return;
  const at = new Date().toISOString();
  const changed = uses.map(({ kind, key, data }) => {
    const it = addUse(items.get(id(kind, key)) ?? { kind, key, data, useCount: 0, lastUsedAt: null, updatedAt: at }, at);
    items.set(id(kind, key), it);
    return it;
  });
  void idbWrite(changed).catch(() => undefined);
  emit();
  enqueueMany(changed.map((it) => ({ type: "doctorItem.used", payload: { kind: it.kind, key: it.key, data: it.data, at, updatedAt: at } })));
}
