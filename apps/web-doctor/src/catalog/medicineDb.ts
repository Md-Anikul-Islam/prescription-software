/**
 * The medicine database on this computer (IndexedDB `clinicalos-medicines`):
 *
 *   medicines  one row per medicine from the platform catalogue (key: id),
 *              indexed by lower-case brand and generic
 *   usage      how often this doctor picked each medicine (key: id or name)
 *   meta       the catalogue version stored, so only a changed list is downloaded
 *
 * Search itself runs on an in-memory copy (see CatalogIndex); this module only
 * stores and loads. Plain IndexedDB, no library.
 */

const DB_NAME = "clinicalos-medicines";
const DB_VERSION = 1;

/** A medicine as stored: the server's columns plus lower-case search keys. */
export type MedicineRow = {
  id: string;
  brand: string;
  generic: string;
  strength: string;
  form: string;
  company: string;
  boostScore: number;
  searchRank: number;
  priceBdt: number | null;
  /** Lower-case brand, for the index and search. */
  b: string;
  /** Lower-case generic. */
  g: string;
};

/** One medicine the doctor has prescribed, with how often and when last. */
export type MedicineUsage = {
  key: string;
  id?: string;
  brand: string;
  generic: string;
  strength: string;
  form: string;
  count: number;
  lastUsed: number;
};

type Meta = { name: "medicines"; version: string; count: number; savedAt: string };

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("medicines")) {
        const s = db.createObjectStore("medicines", { keyPath: "id" });
        s.createIndex("brand", "b");
        s.createIndex("generic", "g");
      }
      if (!db.objectStoreNames.contains("usage")) db.createObjectStore("usage", { keyPath: "key" });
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
    req.onblocked = () => reject(new Error("The medicine database is blocked by another tab"));
  });
  return opening;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted (storage full?)"));
  });
}

function all<T>(store: string): Promise<T[]> {
  return open().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const req = db.transaction(store, "readonly").objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result as T[]);
        req.onerror = () => reject(req.error);
      }),
  );
}

/** Turns the server's compact pack ({ columns, medicines: [[…]] }) into rows. */
export function rowsFromPack(body: { columns: string[]; medicines: unknown[][] }): MedicineRow[] {
  const c = (n: string) => body.columns.indexOf(n);
  const [cId, cBrand, cGen, cStr, cForm, cCo, cBoost, cRank, cPrice] = ["id", "brand", "generic", "strength", "form", "company", "boostScore", "searchRank", "priceBdt"].map(c);
  return body.medicines.map((r) => {
    const brand = String(r[cBrand] ?? "");
    const generic = String(r[cGen] ?? "");
    const price = r[cPrice];
    return {
      id: String(r[cId]),
      brand,
      generic,
      strength: String(r[cStr] ?? ""),
      form: String(r[cForm] ?? ""),
      company: String(r[cCo] ?? ""),
      boostScore: Number(r[cBoost]) || 0,
      searchRank: Number(r[cRank]) || 1000,
      priceBdt: price == null || price === "" ? null : Number(price),
      b: brand.toLowerCase(),
      g: generic.toLowerCase(),
    };
  });
}

export async function readMedicineVersion(): Promise<string | null> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction("meta", "readonly").objectStore("meta").get("medicines");
    req.onsuccess = () => resolve((req.result as Meta | undefined)?.version ?? null);
    req.onerror = () => reject(req.error);
  });
}

export function readMedicines(): Promise<MedicineRow[]> {
  return all<MedicineRow>("medicines");
}

/** Replaces the whole medicine list and its version in one transaction. */
export async function replaceMedicines(version: string, rows: MedicineRow[]): Promise<void> {
  const db = await open();
  const tx = db.transaction(["medicines", "meta"], "readwrite");
  const store = tx.objectStore("medicines");
  store.clear();
  for (const r of rows) store.put(r);
  tx.objectStore("meta").put({ name: "medicines", version, count: rows.length, savedAt: new Date().toISOString() } satisfies Meta);
  await done(tx);
}

/** Applies a delta: changed rows replace theirs, removed ids go, and the version moves on. */
export async function applyMedicineChanges(version: string, changed: MedicineRow[], removed: string[], count: number): Promise<void> {
  const db = await open();
  const tx = db.transaction(["medicines", "meta"], "readwrite");
  const store = tx.objectStore("medicines");
  for (const id of removed) store.delete(id);
  for (const r of changed) store.put(r);
  tx.objectStore("meta").put({ name: "medicines", version, count, savedAt: new Date().toISOString() } satisfies Meta);
  await done(tx);
}

// ---------------------------------------------------------------------------
// Usage: kept in memory too, so the editor can read it without waiting.
// ---------------------------------------------------------------------------

let usage = new Map<string, MedicineUsage>();
let usageLoaded: Promise<void> | null = null;
const usageListeners = new Set<() => void>();

export const usageKey = (m: { id?: string; brand: string; strength: string; form: string }) =>
  m.id || `${m.brand}|${m.strength}|${m.form}`.toLowerCase();

/** Loads usage once; carries over the older localStorage recent list. */
export function loadUsage(): Promise<void> {
  if (usageLoaded) return usageLoaded;
  usageLoaded = (async () => {
    try {
      const rows = await all<MedicineUsage>("usage");
      usage = new Map(rows.map((u) => [u.key, u]));
      const OLD = "cos.editor.recentMeds.v1";
      const old = localStorage.getItem(OLD);
      if (old) {
        const list = JSON.parse(old) as Omit<MedicineUsage, "key" | "count" | "lastUsed">[];
        const now = Date.now();
        const tx = (await open()).transaction("usage", "readwrite");
        (Array.isArray(list) ? list : []).forEach((m, i) => {
          if (!m?.brand) return;
          const key = usageKey(m);
          if (usage.has(key)) return;
          const u: MedicineUsage = { ...m, key, count: 1, lastUsed: now - i };
          usage.set(key, u);
          tx.objectStore("usage").put(u);
        });
        await done(tx);
        localStorage.removeItem(OLD);
      }
    } catch {
      // No IndexedDB: usage stays in memory for this visit.
    }
    usageListeners.forEach((l) => l());
  })();
  return usageLoaded;
}

/** Most used first, then most recent. */
export function listUsage(): MedicineUsage[] {
  return [...usage.values()].sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed);
}

export function usageCount(key: string): number {
  return usage.get(key)?.count ?? 0;
}

/** Counts one more use of a medicine (when it is added to a prescription). */
export function recordUsage(m: { id?: string; brand: string; generic: string; strength: string; form: string }): void {
  const key = usageKey(m);
  const prev = usage.get(key);
  const u: MedicineUsage = { key, id: m.id, brand: m.brand, generic: m.generic, strength: m.strength, form: m.form, count: (prev?.count ?? 0) + 1, lastUsed: Date.now() };
  usage.set(key, u);
  usageListeners.forEach((l) => l());
  void open()
    .then((db) => {
      const tx = db.transaction("usage", "readwrite");
      tx.objectStore("usage").put(u);
      return done(tx);
    })
    .catch(() => undefined);
}

export function onUsageChange(l: () => void): () => void {
  usageListeners.add(l);
  return () => usageListeners.delete(l);
}
