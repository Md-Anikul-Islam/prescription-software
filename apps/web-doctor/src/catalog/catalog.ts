/**
 * Catalogue sync (FEATURE_PLAN §8.3): after login the stored packs load from
 * IndexedDB at once, then the manifest is checked. A pack that is behind asks
 * the server for the rows changed since its revision (`/catalog/changes`) and
 * applies them; the whole pack (gzipped) is downloaded only the first time, or
 * when the server says too much changed (`reset`). Refreshes on login, every
 * 6 hours and when the computer comes back online. Search falls back to the
 * server until a pack is ready, and stays on the server if IndexedDB is
 * unavailable.
 */

import { useSyncExternalStore } from "react";
import { request } from "../api/client";
import { deletePack, idbAvailable, readMeta, readPack, writePack } from "./db";
import { applyMedicineChanges, readMedicines, readMedicineVersion, replaceMedicines, rowsFromPack, type MedicineRow } from "./medicineDb";
import { applyTermsDelta, revOf, type MedicinesDelta, type TermsDelta, type TermsPackBody } from "./delta";
import { refreshDoseRules } from "./doseRules";
import { refreshClinicalSettings } from "./clinical";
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

type Manifest = { terms: string; medicines: string; termsRev?: number; medicinesRev?: number };
type Body = { version: string } & Record<string, unknown>;

const REFRESH_MS = 6 * 60 * 60 * 1000;

let index: CatalogIndex | null = null;
let terms: Body | null = null;
let meds: MedicineRow[] | null = null;
let medsVersion: string | null = null;
let specialty = "";
let status: CatalogStatus = { state: "idle", message: "", terms: 0, medicines: 0, updatedAt: null, busy: false };
let running: Promise<void> | null = null;
let followUp: Promise<void> | null = null;
let timer: number | null = null;
const listeners = new Set<() => void>();

function emit(patch: Partial<CatalogStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}

function rebuild() {
  index = new CatalogIndex((terms as ConstructorParameters<typeof CatalogIndex>[0]) ?? null, meds, specialty);
  emit({ terms: index.termCount, medicines: index.medicineCount });
}

/** Presets from the catalogue DB, medicines from the medicine DB. */
async function loadStored() {
  const [p, rows, version] = await Promise.all([
    readPack("terms").catch(() => undefined),
    readMedicines().catch(() => [] as MedicineRow[]),
    readMedicineVersion().catch(() => null),
  ]);
  if (p?.body) terms = p.body as Body;
  if (rows.length) {
    meds = rows;
    medsVersion = version;
  }
  // Medicines used to be one record in the catalogue DB; free that space.
  void deletePack("medicines").catch(() => undefined);
  if (terms || meds) {
    rebuild();
    const meta = await readMeta("terms").catch(() => undefined);
    emit({ state: "ready", message: "Presets ready", updatedAt: meta?.savedAt ?? null });
  }
}

/** Brings the terms pack up to `target`: a delta when possible, else the whole pack. */
async function refreshTerms(target: string, targetRev: number | undefined) {
  const meta = await readMeta("terms").catch(() => undefined);
  if (terms && meta?.version === target) return;
  const from = revOf(meta?.version);
  if (terms && from != null && targetRev != null) {
    emit({ state: "ready", busy: true, message: "Updating presets…" });
    const d = await request<TermsDelta>(`/catalog/changes?kind=terms&since=${from}`);
    const next = d.reset ? null : applyTermsDelta(terms as TermsPackBody, d);
    if (next) {
      terms = next;
      await writePack("terms", next.version, next, next.terms.length).catch(() => undefined);
      rebuild();
      return;
    }
  }
  emit({ state: index ? "ready" : "loading", busy: true, message: "Downloading presets…" });
  const body = await request<Body>("/catalog/terms");
  terms = body;
  await writePack("terms", body.version, body, Array.isArray(body.terms) ? body.terms.length : 0).catch(() => {
    // Storage full or private mode: keep it in memory for this session.
  });
  rebuild();
}

/** Brings the medicine list up to `target`: a delta when possible, else the whole list. */
async function refreshMedicines(target: string, targetRev: number | undefined) {
  if (meds && medsVersion === target) return;
  const from = revOf(medsVersion);
  if (meds && from != null && targetRev != null) {
    emit({ state: "ready", busy: true, message: "Updating medicine list…" });
    const d = await request<MedicinesDelta>(`/catalog/changes?kind=medicines&since=${from}`);
    if (!d.reset) {
      const changed = rowsFromPack({ columns: d.columns, medicines: d.medicines });
      const gone = new Set([...d.removed, ...changed.map((r) => r.id)]);
      meds = [...meds.filter((r) => !gone.has(r.id)), ...changed];
      medsVersion = `r${d.rev}`;
      rebuild();
      await applyMedicineChanges(medsVersion, changed, d.removed, meds.length).catch(() => undefined);
      return;
    }
  }
  emit({ state: index ? "ready" : "loading", busy: true, message: "Downloading medicine list…" });
  const body = await request<Body>("/catalog/medicines");
  meds = rowsFromPack(body as unknown as Parameters<typeof rowsFromPack>[0]);
  medsVersion = body.version;
  rebuild(); // search works while the rows are written
  emit({ busy: true, message: "Saving medicine list on this computer…" });
  await replaceMedicines(body.version, meds).catch(() => undefined);
}

async function refresh() {
  const manifest = await request<Manifest>("/catalog/manifest");
  const termsMeta = await readMeta("terms").catch(() => undefined);
  if (terms && termsMeta?.version === manifest.terms && meds && medsVersion === manifest.medicines) return;
  await refreshTerms(manifest.terms, manifest.termsRev);
  await refreshMedicines(manifest.medicines, manifest.medicinesRev);
  emit({ state: "ready", busy: false, message: "Presets updated", updatedAt: new Date().toISOString() });
}

/** Starts (or refreshes) the catalogue for the signed-in doctor. Safe to call often. */
/** Refreshes after a change, even if another catalogue refresh is already running. */
export function refreshCatalogAfterChange(): Promise<void> {
  if (running) {
    if (!followUp) {
      followUp = running
        .catch(() => undefined)
        .then(() => {
          followUp = null;
          return startCatalog(specialty);
        });
    }
    return followUp;
  }
  return startCatalog(specialty);
}

export function startCatalog(doctorSpecialty: string | undefined | null): Promise<void> {
  const spec = String(doctorSpecialty ?? "");
  if (spec !== specialty) {
    specialty = spec;
    if (terms || meds) rebuild();
  }
  if (running) return running;
  void refreshDoseRules();
  void refreshClinicalSettings();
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
