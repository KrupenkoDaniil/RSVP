import type { BookDetails, ReadingStatus } from "../api";
import type { ReadingPosition } from "../positions";

export interface DeviceBook extends BookDetails {
  scope: string;
  file: Blob;
  remoteId?: string;
}

export interface ShelfBook extends BookDetails {
  local?: DeviceBook;
  remoteId?: string;
  readingStatus: ReadingStatus;
  lastReadAt: string | null;
}

export interface Activity {
  position?: ReadingPosition;
  finished: boolean;
  at: string;
}

let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("rsvp-library", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("books", { keyPath: ["scope", "sha256"] }).createIndex("scope", "scope");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the device library."));
  }).catch(error => { database = undefined; throw error; });
  return database;
}

export async function deviceBooks(scope: string): Promise<DeviceBook[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("books").objectStore("books").index("scope").getAll(scope);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function writeDeviceBook(book: DeviceBook, remove = false) {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("books", "readwrite");
    const store = transaction.objectStore("books");
    if (remove) store.delete([book.scope, book.sha256]);
    else store.put(book);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Could not save the device library."));
  });
}

const activityKey = (scope: string, sha256: string) => `rsvp-activity:${scope}:${sha256}`;

export function readActivity(scope: string, sha256: string): Activity | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(activityKey(scope, sha256)) ?? "null") as Activity | null;
    if (value && (!value.position || value.position.sha256 === sha256)) return value;
    if (scope === "guest") {
      const previous = JSON.parse(localStorage.getItem(`rsvp-position:${sha256}`) ?? "null") as ReadingPosition | null;
      if (previous?.sha256 === sha256) return { position: previous, finished: false, at: "" };
    }
  } catch { /* Browser storage can be unavailable. */ }
}

export function recordActivity(scope: string, sha256: string, activity: Activity) {
  try { localStorage.setItem(activityKey(scope, sha256), JSON.stringify(activity)); }
  catch { /* Reading can continue when browser storage is unavailable. */ }
}

export function clearActivity(scope: string, sha256: string) {
  try {
    localStorage.removeItem(activityKey(scope, sha256));
    if (scope === "guest") localStorage.removeItem(`rsvp-position:${sha256}`);
  } catch { /* Browser storage can be unavailable. */ }
}

// Pending progress has its own owner-scoped queue. Unuploaded books still rely on activity.
export function clearSyncedActivity(scope: string, books: Pick<DeviceBook, "sha256" | "remoteId">[]) {
  const pending = new Set(books.filter(book => !book.remoteId).map(book => book.sha256));
  const prefix = activityKey(scope, "");
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue;
    const hash = key.slice(prefix.length);
    if (!pending.has(hash)) clearActivity(scope, hash);
  }
}
