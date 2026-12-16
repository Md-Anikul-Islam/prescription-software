/**
 * Catalogue sync (FEATURE_PLAN §8.3): after login the stored packs load from
 * IndexedDB at once, then the manifest is checked and only changed packs are
 * downloaded (whole, gzipped). Refreshes on login, every 6 hours and when the
 * computer comes back online. Search falls back to the server until a pack
 * is ready, and stays on the server if IndexedDB is unavailable.
 */

import { useSyncExternalStore } from "react";
import { request } from "../api/client";
import { idbAvailable, readMeta, readPack, writePack, type PackName } from "./db";
import { CatalogIndex } from "./search";

export type CatalogState = "idle" | "loading" | "ready" | "error" | "unavailable";

export type CatalogStatus = {
  state: CatalogState;
  /** What is happening, in plain words, for the editor's status line. */
  message: string;
  terms: number;
  medicines: number;
  updatedAt: string | null;
  /** A pack is downloading (search works meanwhile with what is loaded). */
  busy: boolean;
};

type Manifest = { terms: string; medicines: string };
type Body = { version: string } & Record<string, unknown>;

const REFRESH_MS = 6 * 60 * 60 * 1000;

let index: CatalogIndex | null = null;
let bodies: Partial<Record<PackName, Body>> = {};
let specialty = "";
let status: CatalogStatus = { state: "idle", message: "", terms: 0, medicines: 0, updatedAt: null, busy: false };
let running: Promise<void> | null = null;
let timer: number | null = null;
const listeners = new Set<() => void>();

function emit(patch: Partial<CatalogStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}

function rebuild() {
  index = new CatalogIndex(
    (bodies.terms as ConstructorParameters<typeof CatalogIndex>[0]) ?? null,
    (bodies.medicines as ConstructorParameters<typeof CatalogIndex>[1]) ?? null,
    specialty,
  );
  emit({ terms: index.termCount, medicines: index.medicineCount });
}

const countOf = (name: PackName, body: Body) => {
  const rows = name === "terms" ? body.terms : body.medicines;
  return Array.isArray(rows) ? rows.length : 0;
};

async function loadStored() {
  for (const name of ["terms", "medicines"] as const) {
    const p = await readPack(name).catch(() => undefined);
    if (p?.body) bodies[name] = p.body as Body;
  }
  if (bodies.terms || bodies.medicines) {
    rebuild();
    const meta = await readMeta("terms").catch(() => undefined);
    emit({ state: "ready", message: "Presets ready", updatedAt: meta?.savedAt ?? null });
  }
}

async function refresh() {
  const manifest = await request<Manifest>("/catalog/manifest");
  const stale: PackName[] = [];
  for (const name of ["terms", "medicines"] as const) {
    const meta = await readMeta(name).catch(() => undefined);
    if (!meta || meta.version !== manifest[name] || !bodies[name]) stale.push(name);
  }
  if (!stale.length) return;
  for (const name of stale) {
    emit({ state: index ? "ready" : "loading", busy: true, message: name === "terms" ? "Downloading presets…" : "Downloading medicine list…" });
    const body = await request<Body>(`/catalog/${name}`);
    bodies[name] = body;
    await writePack(name, body.version, body, countOf(name, body)).catch(() => {
      // Storage full or private mode: keep it in memory for this session.
    });
    rebuild();
  }
  emit({ state: "ready", busy: false, message: "Presets updated", updatedAt: new Date().toISOString() });
}

/** Starts (or refreshes) the catalogue for the signed-in doctor. Safe to call often. */
export function startCatalog(doctorSpecialty: string | undefined | null): Promise<void> {
  const spec = String(doctorSpecialty ?? "");
  if (spec !== specialty) {
    specialty = spec;
    if (bodies.terms || bodies.medicines) rebuild();
  }
  if (running) return running;
  if (!idbAvailable()) {
    emit({ state: "unavailable", message: "Offline presets are not available in this browser; using server search" });
    return Promise.resolve();
  }
  running = (async () => {
    try {
      if (!index) {
        emit({ state: "loading", message: "Loading presets…" });
        await loadStored();
      }
      await refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "failed";
      emit(index ? { state: "ready", busy: false, message: `Using saved presets (update failed: ${msg})` } : { state: "error", busy: false, message: `Presets not loaded: ${msg}` });
    } finally {
      running = null;
    }
  })();
  if (timer == null && typeof window !== "undefined") {
    timer = window.setInterval(() => void startCatalog(specialty), REFRESH_MS);
    window.addEventListener("online", () => void startCatalog(specialty));
  }
  return running;
}

export function getCatalog(): CatalogIndex | null {
  return index;
}

export function getCatalogStatus(): CatalogStatus {
  return status;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Re-renders when the catalogue loads or updates. */
export function useCatalog(): { status: CatalogStatus; index: CatalogIndex | null } {
  const s = useSyncExternalStore(subscribe, getCatalogStatus);
  return { status: s, index };
}
