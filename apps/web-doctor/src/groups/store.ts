/**
 * The doctor's own groups and templates on this computer (FEATURE_PLAN §3.4).
 *
 * Local first: saving, deleting or using a group changes the in-memory list
 * and IndexedDB at once (`clinicalos-doctor-<id>`, store `groups`), then the
 * sync outbox pushes it (`doctorGroup.upsert|delete|used`, see
 * apps/api/src/doctor-groups). So groups work offline and appear on the
 * doctor's other computers after the next pull (`GET /doctors/me/groups?since=`).
 *
 * Templates saved by the editor before groups existed (localStorage
 * `cos.editor.templates.v1.<doctor>`) are moved here once, as templates.
 */

import { useSyncExternalStore } from "react";
import { request } from "../api/client";
import type { RxContentV2 } from "../editor/content";
import { enqueue } from "../sync/engine";
import { contentForGroup, type GroupContent, type GroupSection } from "./apply";

export type DoctorGroup = {
  id: string;
  section: GroupSection;
  name: string;
  content: GroupContent;
  useCount: number;
  lastUsedAt: string | null;
  /** When it was last edited (on any computer): the latest edit wins. */
  updatedAt: string;
};

type ServerGroup = DoctorGroup & { deleted: boolean };
type Stored = DoctorGroup & { deleted?: boolean };

const PULL_MS = 5 * 60 * 1000;
const LEGACY_PREFIX = "cos.editor.templates.v1.";
const MIGRATED_PREFIX = "cos.editor.templates.migrated.";

let doctorId = "";
let groups = new Map<string, Stored>();
let rev = 0;
let ready = false;
let version = 0;
let timer: number | null = null;
let pulling: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  version++;
  snapshotCache = null;
  listeners.forEach((l) => l());
}

// ---------------------------------------------------------------------------
// IndexedDB (one database per doctor, so a shared computer keeps them apart)
// ---------------------------------------------------------------------------

let opening: Promise<IDBDatabase> | null = null;
let openedFor = "";

function idbOk(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

function open(): Promise<IDBDatabase> {
  if (opening && openedFor === doctorId) return opening;
  openedFor = doctorId;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(`clinicalos-doctor-${doctorId}`, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("groups")) db.createObjectStore("groups", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "name" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      opening = null;
      reject(req.error ?? new Error("IndexedDB open failed"));
    };
  });
  return opening;
}

async function idbWrite(put: Stored[], meta?: { rev: number }) {
  if (!idbOk()) return;
  const db = await open();
  const tx = db.transaction(["groups", "meta"], "readwrite");
  for (const g of put) {
    if (g.deleted) tx.objectStore("groups").delete(g.id);
    else tx.objectStore("groups").put(g);
  }
  if (meta) tx.objectStore("meta").put({ name: "groups", rev: meta.rev });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function idbLoad(): Promise<{ list: Stored[]; rev: number }> {
  if (!idbOk()) return { list: [], rev: 0 };
  const db = await open();
  const tx = db.transaction(["groups", "meta"], "readonly");
  const get = <T>(req: IDBRequest) => new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
  const [list, meta] = await Promise.all([
    get<Stored[]>(tx.objectStore("groups").getAll()),
    get<{ rev: number } | undefined>(tx.objectStore("meta").get("groups")),
  ]);
  return { list, rev: meta?.rev ?? 0 };
}

const persist = (g: Stored) => void idbWrite([g]).catch(() => undefined);

// ---------------------------------------------------------------------------
// Pull: server changes since our revision
// ---------------------------------------------------------------------------

/** Server rows win unless this computer has a newer, not-yet-pushed edit. */
function merge(rows: ServerGroup[]): Stored[] {
  const changed: Stored[] = [];
  for (const s of rows) {
    const local = groups.get(s.id);
    if (local && local.updatedAt > s.updatedAt) continue;
    if (s.deleted) groups.delete(s.id);
    else groups.set(s.id, { ...s, deleted: undefined });
    changed.push(s);
  }
  return changed;
}

export function pullGroups(): Promise<void> {
  if (!doctorId) return Promise.resolve();
  if (pulling) return pulling;
  const forDoctor = doctorId;
  pulling = (async () => {
    try {
      const res = await request<{ rev: number; groups: ServerGroup[] }>(`/doctors/me/groups?since=${rev}`);
      if (forDoctor !== doctorId) return;
      const changed = merge(res.groups);
      rev = Math.max(rev, res.rev);
      await idbWrite(changed, { rev }).catch(() => undefined);
      if (changed.length) emit();
    } catch {
      // Offline or signed out: the local copy stays usable.
    } finally {
      pulling = null;
    }
  })();
  return pulling;
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

type LegacyTemplate = { id: string; name: string; savedAt: string; content: RxContentV2 };

/** Moves this doctor's localStorage templates into groups, once. */
function migrateLegacyTemplates() {
  try {
    if (localStorage.getItem(MIGRATED_PREFIX + doctorId)) return;
    const raw = localStorage.getItem(LEGACY_PREFIX + doctorId);
    const list = raw ? (JSON.parse(raw) as LegacyTemplate[]) : [];
    for (const t of Array.isArray(list) ? list : []) {
      if (!t?.name || t.content?.schemaVersion !== 2) continue;
      if ([...groups.values()].some((g) => g.section === "all" && g.name.toLowerCase() === t.name.toLowerCase())) continue;
      saveGroup({ section: "all", name: t.name, content: contentForGroup(t.content, "all") }, t.savedAt);
    }
    localStorage.setItem(MIGRATED_PREFIX + doctorId, new Date().toISOString());
  } catch {
    /* a broken old list is left where it is */
  }
}

/** Loads this doctor's groups and keeps them in step with the server. Safe to call often. */
export async function startGroups(id: string): Promise<void> {
  if (!id || id === doctorId) return;
  doctorId = id;
  groups = new Map();
  rev = 0;
  ready = false;
  emit();
  try {
    const stored = await idbLoad();
    if (id !== doctorId) return;
    for (const g of stored.list) groups.set(g.id, g);
    rev = stored.rev;
  } catch {
    /* no IndexedDB: memory only, filled by the pull */
  }
  migrateLegacyTemplates();
  ready = true;
  emit();
  void pullGroups();
  if (timer == null && typeof window !== "undefined") {
    timer = window.setInterval(() => void pullGroups(), PULL_MS);
    window.addEventListener("online", () => void pullGroups());
  }
}

// ---------------------------------------------------------------------------
// Changes (local first, then the outbox)
// ---------------------------------------------------------------------------

function newId(): string {
  return crypto.randomUUID?.() ?? `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Saves a new group, or replaces one (same id). Returns the saved group. */
export function saveGroup(input: { id?: string; section: GroupSection; name: string; content: GroupContent }, at = new Date().toISOString()): DoctorGroup {
  const prev = input.id ? groups.get(input.id) : undefined;
  const g: DoctorGroup = {
    id: input.id ?? newId(),
    section: input.section,
    name: input.name.trim().replace(/\s+/g, " ").slice(0, 120),
    content: input.content,
    useCount: prev?.useCount ?? 0,
    lastUsedAt: prev?.lastUsedAt ?? null,
    updatedAt: at,
  };
  groups.set(g.id, g);
  persist(g);
  emit();
  enqueue("doctorGroup.upsert", { id: g.id, section: g.section, name: g.name, content: g.content, updatedAt: g.updatedAt });
  return g;
}

export function deleteGroup(id: string) {
  const g = groups.get(id);
  if (!g) return;
  groups.delete(id);
  persist({ ...g, deleted: true });
  emit();
  enqueue("doctorGroup.delete", { id, updatedAt: new Date().toISOString() });
}

export function renameGroup(id: string, name: string) {
  const g = groups.get(id);
  if (g && name.trim()) saveGroup({ ...g, name });
}

/** Counts a use (ranks the doctor's groups by how often they are applied). */
export function markGroupUsed(id: string) {
  const g = groups.get(id);
  if (!g) return;
  const at = new Date().toISOString();
  const next = { ...g, useCount: g.useCount + 1, lastUsedAt: at };
  groups.set(id, next);
  persist(next);
  emit();
  enqueue("doctorGroup.used", { id, at, updatedAt: at });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export type GroupsSnapshot = { ready: boolean; version: number; list: DoctorGroup[] };
let snapshotCache: GroupsSnapshot | null = null;

/** Most used first, then most recently used, then by name. */
const byUse = (a: DoctorGroup, b: DoctorGroup) =>
  b.useCount - a.useCount || (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? "") || a.name.localeCompare(b.name);

export function getGroups(): GroupsSnapshot {
  if (!snapshotCache) snapshotCache = { ready, version, list: [...groups.values()].filter((g) => !g.deleted).sort(byUse) };
  return snapshotCache;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Re-renders when the doctor's groups change. */
export function useDoctorGroups(): GroupsSnapshot {
  return useSyncExternalStore(subscribe, getGroups);
}
