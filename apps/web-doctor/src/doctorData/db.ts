/**
 * The doctor's own data on this computer: one IndexedDB database per doctor
 * (`clinicalos-doctor-<id>`), so a shared computer keeps doctors apart.
 *
 *   groups  groups and templates (groups/store.ts), key: id
 *   items   terms, usual doses, medicine use, editor prefs (doctorData/items.ts), key: id = kind + key
 *   meta    pull revisions, key: name
 *   drafts  unsaved prescriptions (doctorData/drafts.ts), key: patient id
 */

const VERSION = 3;

let opening: Promise<IDBDatabase> | null = null;
let openedFor = "";

export function idbOk(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

export function openDoctorDb(doctorId: string): Promise<IDBDatabase> {
  if (opening && openedFor === doctorId) return opening;
  openedFor = doctorId;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(`clinicalos-doctor-${doctorId}`, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("groups")) db.createObjectStore("groups", { keyPath: "id" });
      if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "name" });
      if (!db.objectStoreNames.contains("drafts")) db.createObjectStore("drafts", { keyPath: "id" });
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

export function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function reqDone<T>(req: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}
