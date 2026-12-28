import { lastChanges } from "./lastChanges";
import type { BoardKeys } from "../sharing/crypto";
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

/** Opens the database once. After a failed attempt, or once the browser closed it, the next call opens it again. */
function database(): Promise<IDBDatabase> {
  if (connection) return connection;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = db.onversionchange = () => {
        db.close();
        if (connection === opening) connection = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  connection = opening;
  opening.catch(() => {
    if (connection === opening) connection = undefined;
  });
  return opening;
}

/**
 * Runs `first` in one transaction and resolves with its result once the transaction is committed: a write can still
 * fail after its request succeeded, e.g. when storage is full, and then nothing of the transaction is stored.
 * `then` gets the result inside the same transaction, so nothing else can write in between. When `first` or `then`
 * throws, the transaction is aborted: left alone, the browser would commit what was requested before the throw.
 */
async function transact<T>(
  mode: IDBTransactionMode,
  first: (store: IDBObjectStore) => IDBRequest<T>,
  then?: (store: IDBObjectStore, result: T) => void,
): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    let request: IDBRequest<T>;
    try {
      request = first(store);
    } catch (error) {
      transaction.abort();
      return reject(error);
    }
    let thrown: unknown;
    if (then) {
      request.onsuccess = () => {
        try {
          then(store, request.result);
        } catch (error) {
          thrown = error;
          transaction.abort();
        }
      };
    }
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(thrown ?? transaction.error ?? new DOMException("The transaction was aborted", "AbortError"));
  });
}

/** Every board with its content, all in memory at once: only for exporting them all. To list them, use `listBoards`. */
export const loadBoards = (): Promise<BoardRecord[]> =>
  transact("readonly", (store) => store.getAll() as IDBRequest<BoardRecord[]>);

/**
 * What this browser knows about every board, and one of them with its content: the board `wanted`, else the first.
 * The browser still reads each record, since a record cannot be read in part, but one at a time: the content of all
 * but `opened` is let go as the reading moves on, so memory holds one board's content, not that of all of them.
 */
export async function listBoards(wanted?: string): Promise<{ boards: BoardInfo[]; opened?: BoardRecord }> {
  const boards: BoardInfo[] = [];
  let opened: BoardRecord | undefined;
  await transact(
    "readonly",
    (store) => store.openCursor(),
    (_store, cursor) => {
      if (!cursor) return;
      const record = cursor.value as BoardRecord;
      const { state: _state, ...info } = record;
      boards.push(info);
      if (!opened || record.id === wanted) opened = record;
      cursor.continue();
    },
  );
  return { boards, opened };
}

export const saveBoard = async (board: BoardRecord): Promise<void> => {
  await transact("readwrite", (store) => store.put(board));
};

/** Deletes a board. With a `replacement`, a board this browser does not have yet, both happen or neither does. */
export const deleteBoard = async (id: string, replacement?: BoardRecord): Promise<void> => {
  await transact("readwrite", (store) => {
    const deletion = store.delete(id);
    if (replacement) store.add(replacement);
    return deletion;
  });
};

/** Deletes an untouched, unshared board only when there are no pending recovery changes. */
export async function deleteUnchanged(id: string, updatedAt: number): Promise<boolean> {
  let gone = true;
  await transact(
    "readwrite",
    (store) => store.get(id) as IDBRequest<BoardRecord | undefined>,
    (store, stored) => {
      if (lastChanges(id) !== undefined || (stored && (stored.keys || stored.updatedAt !== updatedAt))) gone = false;
      else store.delete(id);
    },
  );
  return gone;
}

export const loadBoard = (id: string): Promise<BoardRecord | undefined> =>
  transact("readonly", (store) => store.get(id) as IDBRequest<BoardRecord | undefined>);

/**
 * Saves the record `update` returns, given what is stored now, in one transaction: another tab cannot write in
 * between, so `update` can merge the stored state instead of overwriting it.
 */
export async function saveMerged(
  id: string,
  update: (stored: BoardRecord | undefined) => BoardRecord,
): Promise<void> {
  await transact(
    "readwrite",
    (store) => store.get(id) as IDBRequest<BoardRecord | undefined>,
    (store, stored) => store.put(update(stored)),
  );
}
