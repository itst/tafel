import type { BoardKeys } from "./crypto";
import type { View } from "./model";

/** What this browser knows about a board without its content. `keys` is set once the board is shared. */
export type BoardInfo = {
  id: string;
  name: string;
  view: View;
  updatedAt: number;
  keys?: BoardKeys;
  /** The draft of an AI assistant this board was opened from; `openedAt` is the board's `updatedAt` at that moment. */
  draft?: { id: string; revision: number; openedAt: number; noticeClosed?: true };
};

/** A board as persisted in this browser: its info plus the encoded Yjs document. */
export type BoardRecord = BoardInfo & { state: Uint8Array<ArrayBuffer> };

const DB_NAME = "tafel";
const STORE_NAME = "boards";

let connection: Promise<IDBDatabase> | undefined;

/** `navigator.vendor` of WebKit (Safari, every browser on iPad) and of Chromium (Chrome, Edge, Samsung Internet). */
const SILENT_PERSIST_VENDORS = new Set(["Apple Computer, Inc.", "Google Inc."]);

/**
 * Asks the browser to keep this origin's boards when storage runs low. WebKit and Chromium decide without asking
 * the user (Chromium grants it to installed or often used sites); Firefox would show a prompt, so it is left alone.
 * Failures are ignored.
 */
export async function requestPersistentStorage(): Promise<void> {
  if (!SILENT_PERSIST_VENDORS.has(navigator.vendor) || !navigator.storage?.persist) return;
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    return;
  }
}

function database(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return connection;
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = action(db.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const loadBoards = (): Promise<BoardRecord[]> =>
  run("readonly", (store) => store.getAll() as IDBRequest<BoardRecord[]>);

export const saveBoard = async (board: BoardRecord): Promise<void> => {
  await run("readwrite", (store) => store.put(board));
};

export const deleteBoard = async (id: string): Promise<void> => {
  await run("readwrite", (store) => store.delete(id));
};

/** Deletes a board unless it was saved after `updatedAt`, e.g. by another tab. Says whether it is gone. */
export async function deleteUnchanged(id: string, updatedAt: number): Promise<boolean> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id) as IDBRequest<BoardRecord | undefined>;
    let gone = true;
    request.onsuccess = () => {
      if (request.result && request.result.updatedAt !== updatedAt) gone = false;
      else store.delete(id);
    };
    transaction.oncomplete = () => resolve(gone);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const loadBoard = (id: string): Promise<BoardRecord | undefined> =>
  run("readonly", (store) => store.get(id) as IDBRequest<BoardRecord | undefined>);

/**
 * Saves the record `update` returns, given what is stored now, in one transaction: another tab cannot write in
 * between, so `update` can merge the stored state instead of overwriting it.
 */
export async function saveMerged(
  id: string,
  update: (stored: BoardRecord | undefined) => BoardRecord,
): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id);
    request.onsuccess = () => store.put(update(request.result as BoardRecord | undefined));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
