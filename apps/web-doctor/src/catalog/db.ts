/**
 * IndexedDB for the doctor's preset pack (FEATURE_PLAN §8.2): presets and
 * preset groups (medicines have their own DB, see medicineDb.ts), kept between visits so search works offline
 * and starts instantly. Each pack is replaced whole when its version changes.
 *
 * Plain IndexedDB with a small promise wrapper (no Dexie yet): three data
 * stores holding one record per pack, plus a meta store with versions.
 */

const DB_NAME = "clinicalos-catalog";
const DB_VERSION = 1;

export type PackName = "terms" | "medicines" | "doseRules";

export type PackMeta = {
  name: PackName;
  version: string;
  savedAt: string;
  count: number;
};

/** A stored pack: the server's compact JSON body, as received. */
export type StoredPack = { name: PackName; version: string; body: unknown };

let opening: Promise<IDBDatabase> | null = null;

export function idbAvailable(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("packs")) db.createObjectStore("packs", { keyPath: "name" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "name" });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab upgrading: close so it can proceed; reopen on next use.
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
    req.onblocked = () => reject(new Error("IndexedDB is blocked by another tab"));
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

function get<T>(store: "packs" | "meta", key: string): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const req = db.transaction(store, "readonly").objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
      }),
  );
}

export function readMeta(name: PackName): Promise<PackMeta | undefined> {
  return get<PackMeta>("meta", name);
}

export function readPack(name: PackName): Promise<StoredPack | undefined> {
  return get<StoredPack>("packs", name);
}

/** Replaces a pack and its meta in one transaction. */
export async function writePack(name: PackName, version: string, body: unknown, count: number): Promise<void> {
  const db = await open();
  const tx = db.transaction(["packs", "meta"], "readwrite");
  tx.objectStore("packs").put({ name, version, body } satisfies StoredPack);
  tx.objectStore("meta").put({ name, version, count, savedAt: new Date().toISOString() } satisfies PackMeta);
  await done(tx);
}

export async function deletePack(name: PackName): Promise<void> {
  const db = await open();
  const tx = db.transaction(["packs", "meta"], "readwrite");
  tx.objectStore("packs").delete(name);
  tx.objectStore("meta").delete(name);
  await done(tx);
}

/** Drops everything (sign-out on a shared computer, or a corrupt store). */
export async function clearCatalog(): Promise<void> {
  const db = await open();
  const tx = db.transaction(["packs", "meta"], "readwrite");
  tx.objectStore("packs").clear();
  tx.objectStore("meta").clear();
  await done(tx);
}
