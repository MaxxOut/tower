/**
 * The game save is one JSON string in IndexedDB (browsers clear localStorage more eagerly).
 * Minimal wrapper: one database, one store, key → string.
 */
const DB_NAME = 'tower';
const STORE = 'kv';
const SAVE_KEY = 'save';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let db: Promise<IDBDatabase> | null = null;

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  db ??= open();
  return db.then(
    d =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export function readSave(): Promise<string | null> {
  return run('readonly', s => s.get(SAVE_KEY) as IDBRequest<string | undefined>).then(v => v ?? null);
}

export function writeSave(json: string): Promise<void> {
  return run('readwrite', s => s.put(json, SAVE_KEY)).then(() => undefined);
}

/** Ask the browser not to evict data when storage is low (silently, no prompt). */
export function persistStorage(): void {
  navigator.storage?.persist?.().catch(() => {});
}
