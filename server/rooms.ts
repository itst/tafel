import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, stat, statfs, utimes, writeFile, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import type { WebSocket } from "ws";
import { BOARD_ID, type Entry } from "../shared/protocol.ts";
import { logLines, sizeOf, storedEntry, type StoredEntry } from "./entries.ts";
import { send } from "./messages.ts";
import type { Settings } from "./settings.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const EVICT_GRACE_MS = 1000;

export type Room = {
  id: string;
  verifierHash: Buffer;
  entries: StoredEntry[];
  lastSeq: number;
  /** When someone last changed the board, kept as the log file's modification time; rewriting the log is no change. */
  lastChange: Date;
  clients: Set<Client>;
  writes: Promise<void>;
  /** The log, open for appending while the room is loaded; opened on the first append. */
  log?: FileHandle;
  /** Entries waiting for the next append, so updates arriving together are written at once. */
  unwritten: StoredEntry[];
  /** Size of the entries' data together, held against `maxRoomBytes`. */
  bytes: number;
  /** A write failed: memory and disk no longer agree, so everyone is sent away and the room loads afresh. */
  failed?: true;
};
/** `welcomeBytes` is the size of the welcome it was sent, which may still be waiting to go out on top of its backlog. */
export type Client = { socket: WebSocket; clientId: number; awareness?: string; welcomeBytes: number; refused?: true };

/**
 * A board in memory, or being loaded or created. `users` counts its connected clients and the logins still being
 * checked; the last one to leave frees it, so nobody can be let into a room that has just been dropped.
 */
export type Slot = { room: Promise<Room | undefined>; users: number; whenFreed?: (() => void)[] };

export type ListedBoard = { id: string; bytes: number; lastChange: number; connected: number; trashed: boolean };

/** The boards on disk and those in memory: loading, storing, removing, and who may be in a room when. */
export type Rooms = {
  /** Whether the board is in memory, being loaded or being worked on. */
  has(id: string): boolean;
  /** Whether the board is being taken down: nobody is let in until its files are gone. */
  takenDown(id: string): boolean;
  /** Counts one more user of a board, loading it unless it is in memory; every call needs a matching `leave`. */
  enter(id: string): Slot;
  /** Counts one user less, and frees the board once nobody uses it and everything is written. */
  leave(id: string, slot: Slot): Promise<void>;
  /** Returns the slot's room, creating the board when allowed; of several creating it at once, the first one wins. */
  open(id: string, slot: Slot, verifierHash: Buffer, create: boolean, creator: string, tokenName?: string): Promise<Room | undefined>;
  /** Whether a board of this id is in the trash: then nobody may create one, so that only `restore` brings it back. */
  inTrash(id: string): Promise<boolean>;
  /** What a board holds, or will once loaded: its room's count, else the size of its log, 0 without one. */
  bytesOf(id: string): Promise<number>;
  /**
   * Whether a board that is not in memory is stored with another password than the one hashed to `verifierHash`, going
   * by its small metadata file alone: a wrong password must not make the relay read a log of hundreds of megabytes.
   * False when in doubt (no board, unreadable metadata), so the login decides as before; it checks the password again.
   */
  storedWithAnotherPassword(id: string, verifierHash: Buffer): Promise<boolean>;
  /** Appends an entry to the log; entries arriving before the previous append finished are written together. */
  append(room: Room, entry: StoredEntry): void;
  /** Replaces the log file with the room's entries, atomically; those still waiting are part of those entries. */
  rewrite(room: Room): void;
  diskFull(): boolean;
  /** Measures the free space in `dataDir`; when it cannot, keeps the last answer. Says so once each time space runs short. */
  checkDisk(): Promise<void>;
  /** Deletes a board for good on a participant's request, not into the trash, sending its clients away first. */
  deleteForGood(id: string): Promise<void>;
  /** Every board the relay holds, live and trashed: ids, sizes and times only, since it can read nothing else. */
  list(): Promise<ListedBoard[]>;
  /** Trashes a live board, sending its clients away first, or deletes a trashed one for good. False when there is neither. */
  remove(id: string): Promise<boolean>;
  /**
   * Puts a trashed board back, its metadata last, with a full retention period ahead. False when it is not in the
   * trash or a board of that id exists or is in use.
   */
  restore(id: string): Promise<boolean>;
  /** Removes every board unchanged for `boardRetentionDays`; files not named after a board id are left alone. */
  removeInactive(): Promise<void>;
  /** Deletes for good what has been in the trash for `trashDays`. */
  purgeTrash(): Promise<void>;
};

export const hashVerifier = (verifier: string): Buffer => createHash("sha256").update(Buffer.from(verifier, "base64")).digest();

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT";

/** One log line, or `undefined` for a half-written or otherwise unreadable line. */
function parseEntry(line: string): Entry | undefined {
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value !== "object" || value === null) return undefined;
    const { seq, data } = value as Record<string, unknown>;
    return typeof seq === "number" && Number.isInteger(seq) && seq > 0 && typeof data === "string" ? { seq, data } : undefined;
  } catch {
    return undefined;
  }
}

/** Writes a file so that a crash leaves either the old or the new content, never a part of it. */
async function replaceFile(path: string, content: string | Buffer[], modified = new Date()): Promise<void> {
  await writeFile(`${path}.tmp`, content);
  await utimes(`${path}.tmp`, modified, modified);
  await rename(`${path}.tmp`, path);
}

/** When a file was last modified, or undefined if it does not exist. Throws when that cannot be told. */
async function modifiedAt(file: string): Promise<number | undefined> {
  try {
    return (await stat(file)).mtimeMs;
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

/** Moves a file, replacing the target; false when there was nothing to move. */
async function moveFile(from: string, to: string): Promise<boolean> {
  try {
    await rename(from, to);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** The ids of the boards with a file in `dir`; files not named after a board id are left out. */
async function boardIdsIn(dir: string): Promise<Set<string>> {
  const files = await readdir(dir).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  return new Set(files.map((file) => file.split(".")[0]).filter((id) => BOARD_ID.test(id)));
}

async function closeLog(room: Room): Promise<void> {
  const log = room.log;
  room.log = undefined;
  await log?.close().catch(() => {});
}

/**
 * Queues a write to the room's files. When one fails, memory holds what the disk lacks, and clients were told it is
 * stored: everyone is sent away, the last one out frees the room, and coming back they get what is on disk and send
 * again what it lacks.
 */
function persist(room: Room, write: () => Promise<void>): void {
  room.writes = room.writes.then(write).catch((error: unknown) => {
    console.error(`Writing room ${room.id} failed`, error);
    room.failed = true;
    for (const client of room.clients) client.socket.close(1011, "storage error");
  });
}

/** A room holding `entries`, with no one connected and nothing waiting to be written. */
function newRoom(id: string, verifierHash: Buffer, entries: StoredEntry[], lastChange: Date): Room {
  return {
    id,
    verifierHash,
    entries,
    lastSeq: entries.reduce((max, entry) => Math.max(max, entry.seq), 0),
    lastChange,
    clients: new Set(),
    writes: Promise.resolve(),
    unwritten: [],
    bytes: sizeOf(entries),
  };
}

const IN_USE = Symbol("in use");

/** `created` hears which address made a board, when it is made. */
export function openRooms({ dataDir, minFreeBytes, trashDays, boardRetentionDays }: Settings, created: (address: string) => void): Rooms {
  const trashDir = join(dataDir, "trash");
  const rooms = new Map<string, Slot>();
  /** Boards being taken down, with how many are at it: nobody is let in, so the board's slot gets free and stays free until its files are gone. */
  const takingDown = new Map<string, number>();
  let freeBytes = Infinity;
  let reportedFull = false;

  const metaPath = (id: string): string => join(dataDir, `${id}.json`);
  const logPath = (id: string): string => join(dataDir, `${id}.log`);
  /** Every file a board can have, its metadata first: without it the board no longer exists. */
  const boardFiles = (id: string): string[] => [metaPath(id), `${metaPath(id)}.tmp`, logPath(id), `${logPath(id)}.tmp`];
  const trashedMeta = (id: string): string => join(trashDir, `${id}.json`);
  const trashedLog = (id: string): string => join(trashDir, `${id}.log`);

  const diskFull = (): boolean => freeBytes < minFreeBytes;

  function rewrite(room: Room): void {
    const content = logLines(room.entries);
    const { lastChange } = room;
    room.unwritten = [];
    persist(room, async () => {
      await closeLog(room);
      await replaceFile(logPath(room.id), content, lastChange);
    });
  }

  async function loadRoom(id: string): Promise<Room | undefined> {
    let meta: { verifierHash: string };
    try {
      meta = JSON.parse(await readFile(metaPath(id), "utf8"));
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
    const { mtime } = await stat(logPath(id));
    const log = await readFile(logPath(id), "utf8");
    const lines = log.split("\n").filter(Boolean);
    const entries = lines.map(parseEntry).filter((entry): entry is Entry => entry !== undefined);
    const room = newRoom(id, Buffer.from(meta.verifierHash, "hex"), entries.map(storedEntry), mtime);
    if (entries.length < lines.length) {
      console.warn(`Room ${id}: dropped ${lines.length - entries.length} unreadable log line(s)`);
    }
    if (entries.length < lines.length || (log.length > 0 && !log.endsWith("\n"))) rewrite(room);
    return room;
  }

  async function leave(id: string, slot: Slot): Promise<void> {
    slot.users--;
    const room = await slot.room.catch(() => undefined);
    for (let writes: Promise<void> | undefined; room && writes !== room.writes; ) {
      writes = room.writes;
      await writes;
    }
    if (slot.users > 0 || rooms.get(id) !== slot) return;
    rooms.delete(id);
    if (room) await closeLog(room);
    for (const freed of slot.whenFreed ?? []) freed();
  }

  async function deleteFromTrash(id: string): Promise<void> {
    for (const file of [trashedMeta(id), trashedLog(id)]) await rm(file, { force: true });
  }

  /** Deletes all files of a board for good. Call it while holding the board's slot. */
  async function deleteBoard(id: string): Promise<void> {
    for (const file of boardFiles(id)) await rm(file, { force: true });
  }

  /** Stores a new board before anyone is let in, its metadata last: a board exists once `<id>.json` does. */
  async function createRoom(id: string, verifierHash: Buffer, creator: string, tokenName?: string): Promise<Room> {
    created(creator);
    await deleteFromTrash(id);
    await writeFile(logPath(id), "");
    await replaceFile(metaPath(id), JSON.stringify({ verifierHash: verifierHash.toString("hex"), createdAt: Date.now() }));
    console.log(`Created board ${id}${tokenName === undefined ? "" : ` (token "${tokenName}")`}`);
    return newRoom(id, verifierHash, [], new Date());
  }

  /** When a board was last changed, or undefined if it has no files (any more). */
  async function lastChangeOf(id: string): Promise<number | undefined> {
    const times = await Promise.all(boardFiles(id).map(modifiedAt));
    const found = times.filter((time) => time !== undefined);
    return found.length > 0 ? Math.max(...found) : undefined;
  }

  /**
   * Runs `work` on the files of a board nobody has open, or returns `IN_USE`. It takes the board's slot, so a login
   * meanwhile waits for `work` and then loads the board as `work` left it: missing, unless `work` restored it.
   */
  async function holdBoard<T>(id: string, work: () => Promise<T>): Promise<T | typeof IN_USE> {
    if (rooms.has(id)) return IN_USE;
    const working = work();
    const slot: Slot = { room: working.catch(() => undefined).then(() => loadRoom(id)), users: 1 };
    rooms.set(id, slot);
    try {
      return await working;
    } finally {
      await leave(id, slot);
    }
  }

  /**
   * Takes a board off the relay: into the trash, where it waits `trashDays` from now, or for good when that is 0.
   * Its metadata goes first, since without it the board no longer exists. Call it while holding the board's slot.
   */
  async function trashBoard(id: string): Promise<void> {
    if (trashDays === 0) return deleteBoard(id);
    await mkdir(trashDir, { recursive: true });
    const now = new Date();
    if (await moveFile(metaPath(id), trashedMeta(id))) await utimes(trashedMeta(id), now, now);
    await moveFile(logPath(id), trashedLog(id));
    await deleteBoard(id);
  }

  /** When a board went into the trash: the time on its metadata, or on its log when it had none. */
  async function trashedAt(id: string): Promise<number | undefined> {
    return (await modifiedAt(trashedMeta(id))) ?? (await modifiedAt(trashedLog(id)));
  }

  /** Resolves once nobody uses the board and its last write is done. */
  async function boardFree(id: string): Promise<void> {
    for (let slot = rooms.get(id); slot; slot = rooms.get(id)) {
      const waiting = slot;
      await new Promise<void>((freed) => (waiting.whenFreed ??= []).push(freed));
    }
  }

  /** Tells every client of the board that it is missing and closes them; resolves once the board's slot is free. */
  async function evictBoard(id: string): Promise<void> {
    const room = await rooms.get(id)?.room.catch(() => undefined);
    for (const { socket } of room?.clients ?? []) {
      send(socket, { t: "missing" });
      socket.close();
      setTimeout(() => socket.terminate(), EVICT_GRACE_MS).unref();
    }
    await boardFree(id);
  }

  /**
   * Runs `work` on the files of a board that may be in use: its clients are sent away first, and until `work` is
   * done every login to it is answered `missing`, so nobody ends up in a second copy of the room.
   */
  async function takeDown<T>(id: string, work: () => Promise<T>): Promise<T> {
    takingDown.set(id, (takingDown.get(id) ?? 0) + 1);
    try {
      for (;;) {
        await evictBoard(id);
        const result = await holdBoard(id, work);
        if (result !== IN_USE) return result;
      }
    } finally {
      const others = (takingDown.get(id) ?? 1) - 1;
      if (others > 0) takingDown.set(id, others);
      else takingDown.delete(id);
    }
  }

  /** Removes a board unchanged since `cutoff`, unless it is in use. */
  async function removeIfInactive(id: string, cutoff: number): Promise<void> {
    const changed = await lastChangeOf(id);
    if (changed === undefined || changed >= cutoff) return;
    const removed = await holdBoard(id, () => trashBoard(id));
    if (removed !== IN_USE) console.log(`Removed board ${id}, last changed ${new Date(changed).toISOString()}`);
  }

  /** Size and time of a board from its two files, or undefined without metadata: then it is no board. */
  async function listed(id: string, meta: string, log: string, trashed: boolean): Promise<ListedBoard | undefined> {
    const sizes = await Promise.all([meta, log].map((file) => stat(file).catch(() => undefined)));
    if (!sizes[0]) return undefined;
    return {
      id,
      bytes: sizes.reduce((sum, file) => sum + (file?.size ?? 0), 0),
      lastChange: Math.round((sizes[1] ?? sizes[0]).mtimeMs),
      connected: trashed ? 0 : (rooms.get(id)?.users ?? 0),
      trashed,
    };
  }

  return {
    has: (id) => rooms.has(id),
    takenDown: (id) => takingDown.has(id),
    enter(id) {
      const slot = rooms.get(id) ?? { room: loadRoom(id), users: 0 };
      rooms.set(id, slot);
      slot.users++;
      return slot;
    },
    leave,
    async open(id, slot, verifierHash, create, creator, tokenName) {
      for (;;) {
        const pending = slot.room;
        const room = await pending;
        if (room) return room;
        if (slot.room !== pending) continue;
        if (!create) return undefined;
        slot.room = createRoom(id, verifierHash, creator, tokenName);
      }
    },
    inTrash: async (id) => (await trashedAt(id)) !== undefined,
    async bytesOf(id) {
      const room = await rooms.get(id)?.room.catch(() => undefined);
      if (room) return room.bytes;
      try {
        return (await stat(logPath(id))).size;
      } catch {
        return 0;
      }
    },
    async storedWithAnotherPassword(id, verifierHash) {
      try {
        const meta: { verifierHash?: unknown } = JSON.parse(await readFile(metaPath(id), "utf8"));
        if (typeof meta.verifierHash !== "string") return false;
        const stored = Buffer.from(meta.verifierHash, "hex");
        return stored.length !== verifierHash.length || !timingSafeEqual(stored, verifierHash);
      } catch {
        return false;
      }
    },
    append(room, entry) {
      const batch = room.unwritten;
      batch.push(entry);
      if (batch.length > 1) return;
      persist(room, async () => {
        if (room.unwritten === batch) room.unwritten = [];
        try {
          room.log ??= await open(logPath(room.id), "a");
          await room.log.appendFile(Buffer.concat(logLines(batch)));
        } catch (error) {
          await closeLog(room);
          throw error;
        }
      });
    },
    rewrite,
    diskFull,
    async checkDisk() {
      if (minFreeBytes === 0) return;
      try {
        const { bavail, bsize } = await statfs(dataDir);
        freeBytes = bavail * bsize;
      } catch (error) {
        console.error("Tafel could not measure the free disk space", error);
      }
      if (diskFull() && !reportedFull) {
        console.warn(`Tafel stores no updates and creates no boards: ${freeBytes} bytes free in ${dataDir}, MIN_FREE_BYTES is ${minFreeBytes}`);
      }
      reportedFull = diskFull();
    },
    deleteForGood: (id) =>
      takeDown(id, async () => {
        await deleteBoard(id);
        await deleteFromTrash(id);
        console.log(`Deleted board ${id} on a participant's request`);
      }),
    async list() {
      const live = [...(await boardIdsIn(dataDir))].map((id) => listed(id, metaPath(id), logPath(id), false));
      const trash = [...(await boardIdsIn(trashDir))].map((id) => listed(id, trashedMeta(id), trashedLog(id), true));
      return (await Promise.all([...live, ...trash])).filter((board) => board !== undefined);
    },
    remove: (id) =>
      takeDown(id, async () => {
        if ((await modifiedAt(metaPath(id))) !== undefined) {
          await trashBoard(id);
          console.log(`Removed board ${id} on the operator's request`);
          return true;
        }
        if ((await trashedAt(id)) === undefined) return false;
        await deleteFromTrash(id);
        console.log(`Purged board ${id} from the trash on the operator's request`);
        return true;
      }),
    async restore(id) {
      const restored = await holdBoard(id, async () => {
        if ((await modifiedAt(trashedMeta(id))) === undefined || (await modifiedAt(metaPath(id))) !== undefined) return false;
        const now = new Date();
        if (await moveFile(trashedLog(id), logPath(id))) await utimes(logPath(id), now, now);
        else await writeFile(logPath(id), "");
        await rename(trashedMeta(id), metaPath(id));
        return true;
      });
      return restored === true;
    },
    async removeInactive() {
      const cutoff = Date.now() - boardRetentionDays * DAY_MS;
      for (const id of await boardIdsIn(dataDir)) {
        await removeIfInactive(id, cutoff).catch((error: unknown) => console.error(`Removing board ${id} failed`, error));
      }
    },
    async purgeTrash() {
      const cutoff = Date.now() - trashDays * DAY_MS;
      for (const id of await boardIdsIn(trashDir)) {
        await holdBoard(id, async () => {
          const since = await trashedAt(id);
          if (since === undefined || since >= cutoff) return;
          await deleteFromTrash(id);
          console.log(`Purged board ${id} from the trash`);
        }).catch((error: unknown) => console.error(`Purging board ${id} failed`, error));
      }
    },
  };
}
