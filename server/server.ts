import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, stat, statfs, utimes, writeFile, type FileHandle } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { BOARD_ID, MAX_MESSAGE_BYTES, MAX_NOTICE, MAX_PRESENCE_BYTES, parseVersion, webAddress, type ClientMessage, type Entry, type ServerMessage, type Version } from "../shared/protocol.ts";
import { openDraftStore } from "./draftStore.ts";
import { exampleDirs, loadExamples } from "./examples.ts";
import { findFonts, findHandwriting, type Fonts } from "./fonts.ts";
import { mcpEndpoint } from "./mcp.ts";

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "127.0.0.1";
const DATA_DIR = resolve(process.env.DATA_DIR ?? "data");

/** The bundle sits next to the page it serves; run from source, the page is in `../dist`. */
function defaultDistDir(here: string): string {
  return existsSync(join(here, "index.html")) ? here : resolve(here, "../dist");
}

const DIST_DIR = resolve(process.env.DIST_DIR ?? defaultDistDir(import.meta.dirname));
const APP_FILE = join(DIST_DIR, "index.html");
const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/favicon.svg": { file: "favicon.svg", type: "image/svg+xml" },
  "/favicon.png": { file: "favicon.png", type: "image/png" },
  "/favicon.ico": { file: "favicon.png", type: "image/png" },
  "/apple-touch-icon.png": { file: "apple-touch-icon.png", type: "image/png" },
  "/icon-192.png": { file: "icon-192.png", type: "image/png" },
  "/icon-512.png": { file: "icon-512.png", type: "image/png" },
  "/manifest.webmanifest": { file: "manifest.webmanifest", type: "application/manifest+json" },
};
/** How many reverse proxies in front of the relay add to `X-Forwarded-For`; 0 ignores the header. */
const TRUSTED_PROXIES = Number(process.env.TRUST_PROXY ?? 0);
if (!Number.isInteger(TRUSTED_PROXIES) || TRUSTED_PROXIES < 0) {
  throw new Error(`TRUST_PROXY must be the number of reverse proxies, got "${process.env.TRUST_PROXY}"`);
}
const MAX_FAILURES = 10;
/** Wrong board passwords one address may send in all, whatever boards they name, before it has to wait. */
const MAX_ADDRESS_FAILURES = 100;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;

/** A setting that must be a whole number of at least `min`; refuses to start otherwise. */
function wholeNumber(name: string, fallback: number, min = 0): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min) throw new Error(`${name} must be a whole number of at least ${min}, got "${process.env[name]}"`);
  return value;
}

/** Free space in `DATA_DIR` below which the relay stores no more updates and creates no boards; 0 never checks. */
const MIN_FREE_BYTES = wholeNumber("MIN_FREE_BYTES", 1024 ** 3);
const DISK_CHECK_MS = 5000;
/**
 * The most a board's log may hold, in bytes of its entries' data. A board in use is in memory, so this bounds what one
 * board can take there. Clients compact long before: a log grows to about the size of its snapshot, and a snapshot
 * fits one message.
 */
const MAX_ROOM_BYTES = wholeNumber("MAX_ROOM_BYTES", 4 * MAX_MESSAGE_BYTES, 1);
/**
 * The most the boards one address has open may hold together, in bytes of their logs; 0 sets no limit. Boards in use
 * are in memory, so without it one address could create board after board, fill each to `MAX_ROOM_BYTES` and keep
 * them all open. An address is whoever shares it: an office behind one, or everyone when `TRUST_PROXY` is wrong.
 */
const MAX_ADDRESS_BYTES = wholeNumber("MAX_ADDRESS_BYTES", 2 * 1024 ** 3);
/** Boards one address may create per hour while no create token is required; 0 sets no limit. */
const MAX_NEW_BOARDS_PER_HOUR = wholeNumber("MAX_NEW_BOARDS_PER_HOUR", 30);
const HOUR_MS = 60 * 60 * 1000;
/** How long a client that was answered `full` stays connected, so it can still send a compaction. */
const FULL_GRACE_MS = wholeNumber("FULL_GRACE_MS", 5000);
const HEARTBEAT_MS = Number(process.env.HEARTBEAT_MS ?? 30_000);
const MIN_RECEIVE_BYTES_PER_SECOND = 128 * 1024;
const MAX_BACKLOG_BYTES = Number(process.env.MAX_BACKLOG_BYTES ?? 2 * MAX_MESSAGE_BYTES);
const HELLO_TIMEOUT_MS = 10_000;
/** Longest `CREATE_TOKEN`, in characters, so that a hello carrying it fits `MAX_BYTES_BEFORE_LOGIN`. */
const MAX_CREATE_TOKEN = 256;
/**
 * Bytes a connection may send before it has logged in: one hello, which is about 150 bytes plus the create token
 * (at most `MAX_CREATE_TOKEN` characters of up to 3 bytes each in UTF-8), with its frame header.
 */
const MAX_BYTES_BEFORE_LOGIN = 1024;
const CREATE_TOKEN = process.env.CREATE_TOKEN;
if (CREATE_TOKEN !== undefined && CREATE_TOKEN.trim() === "") {
  throw new Error("CREATE_TOKEN is set but empty, which would let anyone create boards. Give it a value, or remove it to allow that on purpose");
}
if (CREATE_TOKEN !== undefined && CREATE_TOKEN.length > MAX_CREATE_TOKEN) {
  throw new Error(`CREATE_TOKEN must be at most ${MAX_CREATE_TOKEN} characters, got ${CREATE_TOKEN.length}`);
}
const TOKEN_NAME = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * The tokens that allow creating a board, by name: `CREATE_TOKEN` as "default", and the `name:token` entries of
 * `CREATE_TOKENS`. Messages name entries by position and name, never by token.
 */
function readCreateTokens(single: string | undefined, list: string | undefined): Map<string, Buffer> {
  const tokens = new Map<string, Buffer>();
  const add = (name: string, token: string): void => {
    if (tokens.has(name)) throw new Error(`CREATE_TOKENS names "${name}" twice${name === "default" ? ' ("default" is CREATE_TOKEN)' : ""}`);
    tokens.set(name, createHash("sha256").update(token).digest());
  };
  if (single) add("default", single);
  const entries = list?.trim() ? list.split(",") : [];
  entries.forEach((entry, index) => {
    const colon = entry.indexOf(":");
    const name = entry.slice(0, Math.max(0, colon)).trim();
    const token = entry.slice(colon + 1).trim();
    if (colon < 0 || !TOKEN_NAME.test(name) || token.length < 1 || token.length > MAX_CREATE_TOKEN) {
      throw new Error(
        `CREATE_TOKENS entry ${index + 1} must be name:token, the name of letters, digits, "_" or "-" (at most 32) and the token of 1 to ${MAX_CREATE_TOKEN} characters`,
      );
    }
    add(name, token);
  });
  return tokens;
}
const CREATE_TOKENS = readCreateTokens(CREATE_TOKEN, process.env.CREATE_TOKENS);
const BOARD_RETENTION_DAYS = Number(process.env.MAX_AGE_DAYS ?? 7);
if (!Number.isInteger(BOARD_RETENTION_DAYS) || BOARD_RETENTION_DAYS < 1) {
  throw new Error(`MAX_AGE_DAYS must be a whole number of days, got "${process.env.MAX_AGE_DAYS}"`);
}
/** Days a removed board stays in `TRASH_DIR` before it is deleted for good; 0 deletes at once. */
const TRASH_DAYS = Number(process.env.TRASH_DAYS ?? 7);
if (!Number.isInteger(TRASH_DAYS) || TRASH_DAYS < 0) {
  throw new Error(`TRASH_DAYS must be a whole number of days, got "${process.env.TRASH_DAYS}"`);
}
const TRASH_DIR = join(DATA_DIR, "trash");
const DAY_MS = 24 * 60 * 60 * 1000;
/** Lets its holder list, delete and restore boards over `admin/`; unset, those paths do not exist. */
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const MIN_ADMIN_TOKEN = 20;
if (ADMIN_TOKEN !== undefined && ADMIN_TOKEN.length < MIN_ADMIN_TOKEN) {
  throw new Error(`ADMIN_TOKEN must be at least ${MIN_ADMIN_TOKEN} characters, got ${ADMIN_TOKEN.length}`);
}
const EVICT_GRACE_MS = 1000;
/** A line from whoever runs this relay, shown to everyone on a shared board. */
const NOTICE = (process.env.NOTICE ?? "").trim();
if (NOTICE.length > MAX_NOTICE) {
  throw new Error(`NOTICE must be at most ${MAX_NOTICE} characters, got ${NOTICE.length}`);
}
/** Where this relay's app lives now; those who open it at another host are told to take their boards there. */
const MOVED_TO = webAddress(process.env.MOVED_TO);
if (process.env.MOVED_TO && !MOVED_TO) {
  throw new Error(`MOVED_TO must be a full address such as https://example.org/app/, got "${process.env.MOVED_TO}"`);
}
/** The privacy policy of whoever runs this relay; the app links to it. */
const PRIVACY_URL = webAddress(process.env.PRIVACY_URL);
if (process.env.PRIVACY_URL && !PRIVACY_URL) {
  throw new Error(`PRIVACY_URL must be a full address such as https://example.org/privacy.html, got "${process.env.PRIVACY_URL}"`);
}
/**
 * The address at which people open this Tafel, the start of every link the relay hands out. It cannot find it out
 * itself: behind a proxy it sees neither the path nor which of several domains boards should open at.
 */
const PUBLIC_URL = webAddress(process.env.PUBLIC_URL)?.replace(/[?#].*$/, "").replace(/\/*$/, "/");
if (process.env.PUBLIC_URL !== undefined && !PUBLIC_URL) {
  throw new Error(`PUBLIC_URL must be the full address at which people open Tafel, such as https://example.org/tafel/, got "${process.env.PUBLIC_URL}"`);
}
/** "on" lets AI assistants prepare boards over `/mcp` (Model Context Protocol); otherwise neither `/mcp` nor `drafts/` exists. */
const MCP = process.env.MCP ?? "off";
if (MCP !== "on" && MCP !== "off") throw new Error(`MCP must be "on" or "off", got "${MCP}"`);
if (MCP === "on" && !PUBLIC_URL) {
  throw new Error("MCP=on needs PUBLIC_URL, the address at which people open Tafel, such as https://example.org/tafel/, for the links to the boards");
}
const DRAFTS_DIR = join(DATA_DIR, "drafts");
/** Not where clients look up how to sign in, which may end in `/mcp` too: a 404 there tells them that nobody has to. */
const MCP_PATH = /^(?!.*\/\.well-known\/).*\/mcp\/?$/;
const DRAFT_PATH = /\/drafts\/([^/]+)$/;
/** Fonts of whoever runs this relay, for the font menu; see `findFonts`. */
const FONTS: Fonts = process.env.FONTS_DIR ? await findFonts(resolve(process.env.FONTS_DIR), console.log) : { offered: [], files: new Map() };
const HANDWRITING_FONT = await findHandwriting(join(DIST_DIR, "handwriting"), FONTS.files);
const FONT_PATH = /\/fonts\/([^/]+)$/;
const PRUNE_INTERVAL_MS = Number(process.env.PRUNE_INTERVAL_MS ?? 60 * 60 * 1000);

type Room = {
  id: string;
  verifierHash: Buffer;
  entries: Entry[];
  lastSeq: number;
  /** When someone last changed the board, kept as the log file's modification time; rewriting the log is no change. */
  lastChange: Date;
  clients: Set<Client>;
  writes: Promise<void>;
  /** The log, open for appending while the room is loaded; opened on the first append. */
  log?: FileHandle;
  /** Log lines waiting for the next append, so updates arriving together are written at once. */
  unwritten: string[];
  /** Size of the entries' data together, held against `MAX_ROOM_BYTES`. */
  bytes: number;
  /** A write failed: memory and disk no longer agree, so everyone is sent away and the room loads afresh. */
  failed?: true;
};
/** `welcomeBytes` is the size of the welcome it was sent, which may still be waiting to go out on top of its backlog. */
type Client = { socket: WebSocket; clientId: number; awareness?: string; welcomeBytes: number; refused?: true };

/**
 * A board in memory, or being loaded or created. `users` counts its connected clients and the logins still being
 * checked; the last one to leave frees it, so nobody can be let into a room that has just been dropped.
 */
type Slot = { room: Promise<Room | undefined>; users: number; whenFreed?: (() => void)[] };
type Login = { room: Room; slot: Slot };

const rooms = new Map<string, Slot>();
/** Boards being taken down, with how many are at it: nobody is let in, so the board's slot gets free and stays free until its files are gone. */
const takingDown = new Map<string, number>();
type Failures = Map<string, number[]>;
/**
 * Wrong board passwords by address and board, so one person's typos do not lock a whole room behind one address out of
 * other boards, and wrong create tokens by address alone. Apart from them all wrong passwords of an address
 * (`addressFailures`, against trying many boards) and wrong admin tokens: an operator stays in when a participant
 * mistypes, and the other way round.
 */
const failures: Failures = new Map();
const addressFailures: Failures = new Map();
const adminFailures: Failures = new Map();
/** When which address created a board, while creating needs no token. */
const creations: Failures = new Map();

/** What each address has open: per board, how many of its connections and how to tell what the board holds now. */
const holdings = new Map<string, Map<string, { connections: number; bytes: () => number }>>();

/** The bytes the boards `address` has open hold together, leaving out `except`. */
function heldBy(address: string, except: string): number {
  let bytes = 0;
  for (const [board, held] of holdings.get(address) ?? []) if (board !== except) bytes += held.bytes();
  return bytes;
}

/** Whether `address` may have `board` open while it holds `bytes`, going by what else the address has open. */
const hasRoomFor = (address: string, board: string, bytes: number): boolean =>
  MAX_ADDRESS_BYTES === 0 || heldBy(address, board) + bytes <= MAX_ADDRESS_BYTES;

/** Counts one more connection of `address` to `board`; `bytes` tells what the board holds, once known for sure. */
function hold(address: string, board: string, bytes?: () => number): void {
  const boards = holdings.get(address) ?? new Map<string, { connections: number; bytes: () => number }>();
  holdings.set(address, boards);
  const held = boards.get(board) ?? { connections: 0, bytes: () => 0 };
  boards.set(board, { connections: held.connections + 1, bytes: bytes ?? held.bytes });
}

function release(address: string, board: string): void {
  const boards = holdings.get(address);
  const held = boards?.get(board);
  if (!boards || !held) return;
  if (held.connections > 1) boards.set(board, { ...held, connections: held.connections - 1 });
  else boards.delete(board);
  if (boards.size === 0) holdings.delete(address);
}

/** What a board holds, or will once loaded: its room's count, else the size of its log, 0 without one. */
async function boardBytes(id: string): Promise<number> {
  const room = await rooms.get(id)?.room.catch(() => undefined);
  if (room) return room.bytes;
  try {
    return (await stat(logPath(id))).size;
  } catch {
    return 0;
  }
}

const metaPath = (id: string): string => join(DATA_DIR, `${id}.json`);
const logPath = (id: string): string => join(DATA_DIR, `${id}.log`);
/** Every file a board can have, its metadata first: without it the board no longer exists. */
const boardFiles = (id: string): string[] => [metaPath(id), `${metaPath(id)}.tmp`, logPath(id), `${logPath(id)}.tmp`];
const trashedMeta = (id: string): string => join(TRASH_DIR, `${id}.json`);
const trashedLog = (id: string): string => join(TRASH_DIR, `${id}.log`);
const hashVerifier = (verifier: string): Buffer => createHash("sha256").update(Buffer.from(verifier, "base64")).digest();

/** A room holding `entries`, with no one connected and nothing waiting to be written. */
function newRoom(id: string, verifierHash: Buffer, entries: Entry[], lastChange: Date): Room {
  return {
    id,
    verifierHash,
    entries,
    lastSeq: entries.reduce((max, entry) => Math.max(max, entry.seq), 0),
    lastChange,
    clients: new Set(),
    writes: Promise.resolve(),
    unwritten: [],
    bytes: entries.reduce((sum, entry) => sum + entry.data.length, 0),
  };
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
  const room = newRoom(id, Buffer.from(meta.verifierHash, "hex"), entries, mtime);
  if (entries.length < lines.length) {
    console.warn(`Room ${id}: dropped ${lines.length - entries.length} unreadable log line(s)`);
  }
  if (entries.length < lines.length || (log.length > 0 && !log.endsWith("\n"))) rewriteLog(room);
  return room;
}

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
async function replaceFile(path: string, content: string, modified = new Date()): Promise<void> {
  await writeFile(`${path}.tmp`, content);
  await utimes(`${path}.tmp`, modified, modified);
  await rename(`${path}.tmp`, path);
}

/** Replaces the log file with the room's entries, atomically; lines still waiting are part of those entries. */
function rewriteLog(room: Room): void {
  const content = room.entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
  const { lastChange } = room;
  room.unwritten = [];
  persist(room, async () => {
    await closeLog(room);
    await replaceFile(logPath(room.id), content, lastChange);
  });
}

/** Counts one more user of a board, loading it unless it is in memory; every call needs a matching `leaveSlot`. */
function enterSlot(id: string): Slot {
  const slot = rooms.get(id) ?? { room: loadRoom(id), users: 0 };
  rooms.set(id, slot);
  slot.users++;
  return slot;
}

/** Counts one user less, and frees the board once nobody uses it and everything is written. */
async function leaveSlot(id: string, slot: Slot): Promise<void> {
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

/** Returns the slot's room, creating the board when allowed; of several creating it at once, the first one wins. */
async function openRoom(id: string, slot: Slot, verifierHash: Buffer, create: boolean, creator: string, tokenName?: string): Promise<Room | undefined> {
  for (;;) {
    const pending = slot.room;
    const room = await pending;
    if (room) return room;
    if (slot.room !== pending) continue;
    if (!create) return undefined;
    slot.room = createRoom(id, verifierHash, creator, tokenName);
  }
}

/** Stores a new board before anyone is let in, its metadata last: a board exists once `<id>.json` does. */
async function createRoom(id: string, verifierHash: Buffer, creator: string, tokenName?: string): Promise<Room> {
  record(creator, creations, HOUR_MS);
  await deleteFromTrash(id);
  await writeFile(logPath(id), "");
  await replaceFile(metaPath(id), JSON.stringify({ verifierHash: verifierHash.toString("hex"), createdAt: Date.now() }));
  console.log(`Created board ${id}${tokenName === undefined ? "" : ` (token "${tokenName}")`}`);
  return newRoom(id, verifierHash, [], new Date());
}

/** Appends an entry to the log; entries arriving before the previous append finished are written together. */
function appendEntry(room: Room, entry: Entry): void {
  const batch = room.unwritten;
  batch.push(`${JSON.stringify(entry)}\n`);
  if (batch.length > 1) return;
  persist(room, async () => {
    if (room.unwritten === batch) room.unwritten = [];
    try {
      room.log ??= await open(logPath(room.id), "a");
      await room.log.appendFile(batch.join(""));
    } catch (error) {
      await closeLog(room);
      throw error;
    }
  });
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

let freeBytes = Infinity;
let reportedFull = false;

/** Measures the free space in `DATA_DIR`; when it cannot, keeps the last answer. Says so once each time space runs short. */
async function checkDisk(): Promise<void> {
  if (MIN_FREE_BYTES === 0) return;
  try {
    const { bavail, bsize } = await statfs(DATA_DIR);
    freeBytes = bavail * bsize;
  } catch (error) {
    console.error("Tafel could not measure the free disk space", error);
  }
  if (diskFull() && !reportedFull) {
    console.warn(`Tafel stores no updates and creates no boards: ${freeBytes} bytes free in ${DATA_DIR}, MIN_FREE_BYTES is ${MIN_FREE_BYTES}`);
  }
  reportedFull = diskFull();
}

const diskFull = (): boolean => freeBytes < MIN_FREE_BYTES;

/** Answers `full` to an update that was not stored. The client may still compact; then it is disconnected, so a page that does not know `full` resyncs. */
function refuseUpdate(client: Client): void {
  if (client.refused) return;
  client.refused = true;
  send(client.socket, { t: "full" });
  setTimeout(() => client.socket.close(1013, "full"), FULL_GRACE_MS).unref();
}

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT";

/** When a file was last modified, or undefined if it does not exist. Throws when that cannot be told. */
async function modifiedAt(file: string): Promise<number | undefined> {
  try {
    return (await stat(file)).mtimeMs;
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

/** When a board was last changed, or undefined if it has no files (any more). */
async function lastChangeOf(id: string): Promise<number | undefined> {
  const times = await Promise.all(boardFiles(id).map(modifiedAt));
  const found = times.filter((time) => time !== undefined);
  return found.length > 0 ? Math.max(...found) : undefined;
}

const IN_USE = Symbol("in use");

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
    await leaveSlot(id, slot);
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

/** Deletes all files of a board for good. Call it while holding the board's slot. */
async function deleteBoard(id: string): Promise<void> {
  for (const file of boardFiles(id)) await rm(file, { force: true });
}

async function deleteFromTrash(id: string): Promise<void> {
  for (const file of [trashedMeta(id), trashedLog(id)]) await rm(file, { force: true });
}

/**
 * Takes a board off the relay: into the trash, where it waits `TRASH_DAYS` from now, or for good when that is 0.
 * Its metadata goes first, since without it the board no longer exists. Call it while holding the board's slot.
 */
async function trashBoard(id: string): Promise<void> {
  if (TRASH_DAYS === 0) return deleteBoard(id);
  await mkdir(TRASH_DIR, { recursive: true });
  const now = new Date();
  if (await moveFile(metaPath(id), trashedMeta(id))) await utimes(trashedMeta(id), now, now);
  await moveFile(logPath(id), trashedLog(id));
  await deleteBoard(id);
}

/** The ids of the boards with a file in `dir`; files not named after a board id are left out. */
async function boardIdsIn(dir: string): Promise<Set<string>> {
  const files = await readdir(dir).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  return new Set(files.map((file) => file.split(".")[0]).filter((id) => BOARD_ID.test(id)));
}

/** When a board went into the trash: the time on its metadata, or on its log when it had none. */
async function trashedAt(id: string): Promise<number | undefined> {
  return (await modifiedAt(trashedMeta(id))) ?? (await modifiedAt(trashedLog(id)));
}

/** Deletes for good what has been in the trash for `TRASH_DAYS`. */
async function purgeTrash(): Promise<void> {
  const cutoff = Date.now() - TRASH_DAYS * DAY_MS;
  for (const id of await boardIdsIn(TRASH_DIR)) {
    await holdBoard(id, async () => {
      const since = await trashedAt(id);
      if (since === undefined || since >= cutoff) return;
      await deleteFromTrash(id);
      console.log(`Purged board ${id} from the trash`);
    }).catch((error: unknown) => console.error(`Purging board ${id} failed`, error));
  }
}

/**
 * Puts a trashed board back, its metadata last, with a full retention period ahead. False when it is not in the
 * trash or a board of that id exists or is in use.
 */
async function restoreBoard(id: string): Promise<boolean> {
  const restored = await holdBoard(id, async () => {
    if ((await modifiedAt(trashedMeta(id))) === undefined || (await modifiedAt(metaPath(id))) !== undefined) return false;
    const now = new Date();
    if (await moveFile(trashedLog(id), logPath(id))) await utimes(logPath(id), now, now);
    else await writeFile(logPath(id), "");
    await rename(trashedMeta(id), metaPath(id));
    return true;
  });
  return restored === true;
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

/** Removes every board unchanged for `BOARD_RETENTION_DAYS`; files not named after a board id are left alone. */
async function removeInactiveBoards(): Promise<void> {
  const cutoff = Date.now() - BOARD_RETENTION_DAYS * DAY_MS;
  for (const id of await boardIdsIn(DATA_DIR)) {
    await removeIfInactive(id, cutoff).catch((error: unknown) => console.error(`Removing board ${id} failed`, error));
  }
}

/**
 * Looks for inactive boards every `PRUNE_INTERVAL_MS`, never twice at once. The first look waits as long, so that
 * boards open during a restart are in use again by then.
 */
function keepRemovingInactiveBoards(): void {
  setTimeout(async () => {
    await removeInactiveBoards().catch((error: unknown) => console.error("Looking for inactive boards failed", error));
    await purgeTrash().catch((error: unknown) => console.error("Emptying the trash failed", error));
    await assistants?.drafts.prune().catch((error: NodeJS.ErrnoException) => console.error(`Deleting expired drafts failed: ${error.code}`));
    keepRemovingInactiveBoards();
  }, PRUNE_INTERVAL_MS);
}

/** IPv4 address, or the /64 prefix of an IPv6 address, since one IPv6 user usually controls a whole /64. */
function rateLimitKey(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(":")) return address;
  const [head, tail = ""] = address.split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
}

/**
 * The address a connection comes from. Each proxy appends the address it saw to `X-Forwarded-For`, so only the last
 * `TRUSTED_PROXIES` entries can be believed; whatever precedes them was sent by the client.
 */
function clientAddress(request: IncomingMessage): string {
  const forwarded = request.headers["x-forwarded-for"];
  if (TRUSTED_PROXIES === 0 && forwarded !== undefined && !warnedAboutProxy) {
    warnedAboutProxy = true;
    console.warn(
      "Tafel: a request carries X-Forwarded-For, but TRUST_PROXY is 0. Behind a reverse proxy everyone then counts as one address for the login limits; set TRUST_PROXY to the number of proxies",
    );
  }
  const added = TRUSTED_PROXIES > 0 && typeof forwarded === "string" ? forwarded.split(",").at(-TRUSTED_PROXIES)?.trim() : undefined;
  return rateLimitKey(added || (request.socket.remoteAddress ?? "unknown"));
}

let warnedAboutProxy = false;

function forgetOldFailures(): void {
  for (const [kind, windowMs] of [[failures, FAILURE_WINDOW_MS], [addressFailures, FAILURE_WINDOW_MS], [adminFailures, FAILURE_WINDOW_MS], [creations, HOUR_MS]] as const) {
    for (const key of kind.keys()) {
      const kept = recent(key, kind, windowMs);
      if (kept.length === 0) kind.delete(key);
      else kind.set(key, kept);
    }
  }
}

function recent(key: string, kind: Failures, windowMs = FAILURE_WINDOW_MS): number[] {
  const now = Date.now();
  return (kind.get(key) ?? []).filter((time) => now - time < windowMs);
}

function record(key: string, kind: Failures, windowMs = FAILURE_WINDOW_MS): void {
  kind.set(key, [...recent(key, kind, windowMs), Date.now()]);
}

function tooManyFailures(address: string, kind: Failures): boolean {
  return recent(address, kind).length >= MAX_FAILURES;
}

const onBoard = (address: string, board: string): string => `${address} ${board}`;

/** Whether logins from `address` to `board` have to wait: after wrong passwords for this board, wrong create tokens, or wrong passwords across many boards. */
function loginLimited(address: string, board: string): boolean {
  return (
    tooManyFailures(onBoard(address, board), failures) ||
    tooManyFailures(address, failures) ||
    recent(address, addressFailures).length >= MAX_ADDRESS_FAILURES
  );
}

function recordWrongPassword(address: string, board: string): void {
  record(onBoard(address, board), failures);
  record(address, addressFailures);
}

/** Whether `address` may create one more board now: always with a create token, else `MAX_NEW_BOARDS_PER_HOUR`. */
function mayCreateMore(address: string): boolean {
  if (CREATE_TOKENS.size > 0 || MAX_NEW_BOARDS_PER_HOUR === 0) return true;
  return recent(address, creations, HOUR_MS).length < MAX_NEW_BOARDS_PER_HOUR;
}

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

/**
 * Encodes the message once and sends the same bytes to every other client, as a text frame like `send`. A client whose
 * unsent data would exceed its welcome plus `MAX_BACKLOG_BYTES` receives more slowly than the board changes: it is
 * disconnected, so the backlog cannot grow without bound, and resyncs when it reconnects.
 */
function broadcast(room: Room, sender: Client, message: ServerMessage): void {
  const encoded = Buffer.from(JSON.stringify(message));
  for (const client of room.clients) {
    if (client === sender || client.socket.readyState !== client.socket.OPEN) continue;
    if (client.socket.bufferedAmount + encoded.length > client.welcomeBytes + MAX_BACKLOG_BYTES) client.socket.terminate();
    else client.socket.send(encoded, { binary: false });
  }
}

function parseMessage(text: string): ClientMessage | undefined {
  try {
    const message: unknown = JSON.parse(text);
    return typeof message === "object" && message !== null && typeof (message as { t?: unknown }).t === "string"
      ? (message as ClientMessage)
      : undefined;
  } catch {
    return undefined;
  }
}

function handleConnection(socket: WebSocket, request: IncomingMessage): void {
  const address = clientAddress(request);
  let login: Login | undefined;
  let client: Client | undefined;
  /** The board this connection counts for among what its address has open (see `holdings`), until it closes. */
  let held: string | undefined;
  const helloTimer = setTimeout(() => socket.close(1008, "no hello"), HELLO_TIMEOUT_MS);
  /**
   * The socket accepts messages up to `MAX_MESSAGE_BYTES` and buffers each until it is complete, so until login the
   * raw bytes are counted as they arrive: a connection without the password cannot make the relay hold 100 MB.
   */
  let bytesBeforeLogin = 0;
  const limitBeforeLogin = (chunk: Buffer): void => {
    bytesBeforeLogin += chunk.length;
    if (bytesBeforeLogin > MAX_BYTES_BEFORE_LOGIN) request.socket.destroy();
  };
  request.socket.on("data", limitBeforeLogin);

  const handle = async (raw: RawData): Promise<void> => {
    const message = parseMessage(raw.toString());
    if (!message) {
      socket.close(1003, "invalid message");
      return;
    }
    if (!login || !client) {
      if (message.t !== "hello" || client) return;
      client = { socket, clientId: Number(message.client), welcomeBytes: 0 };
      const accepted = await authenticate(socket, address, message, (board, bytes) => {
        if (socket.readyState !== socket.OPEN || !hasRoomFor(address, board, bytes)) return false;
        hold(address, board, () => bytes);
        held = board;
        return true;
      });
      if (!accepted) return;
      if (takingDown.has(message.board)) refuse(socket, "missing");
      if (socket.readyState !== socket.OPEN) return leaveSlot(message.board, accepted.slot);
      if (accepted.room.failed) {
        socket.close(1011, "storage error");
        return leaveSlot(message.board, accepted.slot);
      }
      login = accepted;
      const { room: joined } = accepted;
      release(address, joined.id);
      hold(address, joined.id, () => joined.bytes);
      clearTimeout(helloTimer);
      request.socket.off("data", limitBeforeLogin);
      admit(login.room, client);
      return;
    }
    const { room } = login;
    if (room.failed) return;
    switch (message.t) {
      case "update": {
        const data = String(message.data);
        const grown = room.bytes + data.length;
        if (client.refused || diskFull() || grown > MAX_ROOM_BYTES || !hasRoomFor(address, room.id, grown)) return refuseUpdate(client);
        const entry: Entry = { seq: ++room.lastSeq, data };
        room.bytes += data.length;
        room.entries.push(entry);
        room.lastChange = new Date();
        appendEntry(room, entry);
        send(socket, { t: "ack", seq: entry.seq });
        broadcast(room, client, { t: "update", ...entry });
        break;
      }
      case "awareness":
        if (String(message.data).length > MAX_PRESENCE_BYTES) {
          socket.close(1009, "presence too large");
          break;
        }
        client.awareness = String(message.data);
        broadcast(room, client, { t: "awareness", data: client.awareness });
        break;
      case "compact": {
        const upTo = Number(message.upTo);
        if (!(Number.isInteger(upTo) && upTo > 0 && upTo <= room.lastSeq)) break;
        room.entries = [{ seq: upTo, data: String(message.data) }, ...room.entries.filter((entry) => entry.seq > upTo)];
        room.bytes = room.entries.reduce((sum, entry) => sum + entry.data.length, 0);
        rewriteLog(room);
        break;
      }
      case "delete":
        await takeDown(room.id, async () => {
          await deleteBoard(room.id);
          await deleteFromTrash(room.id);
          console.log(`Deleted board ${room.id} on a participant's request`);
        });
        break;
    }
  };

  socket.on("message", (raw: RawData) =>
    handle(raw).catch((error: unknown) => {
      console.error("Tafel: closing connection after an error", error);
      socket.close(1011, "server error");
    }),
  );

  socket.on("close", () => {
    clearTimeout(helloTimer);
    if (held !== undefined) release(address, held);
    if (!login || !client) return;
    const { room, slot } = login;
    room.clients.delete(client);
    broadcast(room, client, { t: "leave", client: client.clientId });
    void leaveSlot(room.id, slot);
  });
}

/**
 * Checks a hello. On success the caller holds the returned slot and must leave it; otherwise the client was refused.
 * `reserve` is asked before the board is loaded whether the address has room for what it holds (see `holdings`).
 */
async function authenticate(
  socket: WebSocket,
  address: string,
  hello: Extract<ClientMessage, { t: "hello" }>,
  reserve: (board: string, bytes: number) => boolean,
): Promise<Login | undefined> {
  if (!BOARD_ID.test(String(hello.board)) || typeof hello.verifier !== "string") return refuse(socket, "denied");
  if (loginLimited(address, hello.board)) return refuse(socket, "limited");
  if (!rooms.has(hello.board) && (await storedWithAnotherPassword(hello.board, hashVerifier(hello.verifier)))) {
    if (loginLimited(address, hello.board)) return refuse(socket, "limited");
    recordWrongPassword(address, hello.board);
    return refuse(socket, "denied");
  }
  if (!reserve(hello.board, await boardBytes(hello.board))) return refuse(socket, "full");
  if (takingDown.has(hello.board)) return refuse(socket, "missing");
  const slot = enterSlot(hello.board);
  let room: Room | undefined;
  try {
    room = await checkLogin(socket, address, hello, slot);
  } finally {
    if (!room) void leaveSlot(hello.board, slot);
  }
  return room && { room, slot };
}

/**
 * Whether a board that is not in memory is stored with another password than the one hashed to `verifierHash`, going
 * by its small metadata file alone: a wrong password must not make the relay read a log of hundreds of megabytes.
 * False when in doubt (no board, unreadable metadata), so `checkLogin` decides as before; it checks the password again.
 */
async function storedWithAnotherPassword(id: string, verifierHash: Buffer): Promise<boolean> {
  try {
    const meta: { verifierHash?: unknown } = JSON.parse(await readFile(metaPath(id), "utf8"));
    if (typeof meta.verifierHash !== "string") return false;
    const stored = Buffer.from(meta.verifierHash, "hex");
    return stored.length !== verifierHash.length || !timingSafeEqual(stored, verifierHash);
  } catch {
    return false;
  }
}

/** The room `hello` may join. Failures are counted again after loading, since many logins can wait for one load. */
async function checkLogin(
  socket: WebSocket,
  address: string,
  hello: Extract<ClientMessage, { t: "hello" }>,
  slot: Slot,
): Promise<Room | undefined> {
  const verifierHash = hashVerifier(hello.verifier);
  const tokenName = hello.create === true ? createTokenName(String(hello.token ?? "")) : undefined;
  const allowed = hello.create === true && (CREATE_TOKENS.size === 0 || tokenName !== undefined);
  const hasRoom = allowed && !diskFull() && mayCreateMore(address);
  const room = await openRoom(hello.board, slot, verifierHash, hasRoom, address, tokenName);
  if (loginLimited(address, hello.board)) return refuse(socket, "limited");
  if (!room && hello.create !== true) return refuse(socket, "missing");
  if (!room && allowed) return refuse(socket, "full");
  if (!room) {
    record(address, failures);
    return refuse(socket, "denied");
  }
  if (!timingSafeEqual(room.verifierHash, verifierHash)) {
    recordWrongPassword(address, hello.board);
    return refuse(socket, "denied");
  }
  return room;
}

/** Tells the client why it may not join, then closes the connection. */
function refuse(socket: WebSocket, reason: "denied" | "missing" | "limited" | "full"): undefined {
  send(socket, { t: reason });
  socket.close();
  return undefined;
}

/** The name of the create token `token` is, if any. Compares with every token, each in constant time. */
function createTokenName(token: string): string | undefined {
  const given = createHash("sha256").update(token).digest();
  let found: string | undefined;
  for (const [name, expected] of CREATE_TOKENS) {
    if (timingSafeEqual(expected, given)) found = name;
  }
  return found;
}

function admit(room: Room, client: Client): void {
  room.clients.add(client);
  const awareness = [...room.clients].flatMap((other) => (other !== client && other.awareness ? [other.awareness] : []));
  const welcome = JSON.stringify({
    t: "welcome",
    entries: room.entries,
    awareness,
    lastChange: room.lastChange.getTime(),
  } satisfies ServerMessage);
  client.welcomeBytes = Buffer.byteLength(welcome);
  if (client.socket.readyState === client.socket.OPEN) client.socket.send(welcome);
}

const BASE_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-write=(self)",
};

/** The live build id and deploy label from `dist/version.json`, read per request since client-only deploys do not restart. */
async function liveVersion(): Promise<Version> {
  try {
    return parseVersion(JSON.parse(await readFile(join(DIST_DIR, "version.json"), "utf8")));
  } catch {
    return {};
  }
}

const safeHost = (request: IncomingMessage): string => (request.headers.host ?? "").replace(/[^a-z0-9.:[\]-]/gi, "");

/** Strict CSP: only the app's own inline scripts (by hash), images from the app or data URLs, sockets to this host. */
function contentSecurityPolicy(html: string, host: string): string {
  const scriptHashes = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(
    ([, body]) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`,
  );
  return [
    "default-src 'none'",
    `script-src ${scriptHashes.join(" ")}`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data: blob:",
    ...(FONTS.files.size > 0 ? ["font-src 'self'"] : []),
    `connect-src 'self' wss://${host} ws://${host}`,
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types 'none'",
  ].join("; ");
}

function isSameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

const ADMIN_PATH = /\/admin\/boards(?:\/([^/]+)(\/restore)?)?$/;
const ADMIN_HEADERS = { ...BASE_HEADERS, "cache-control": "no-store" };

function isAdmin(request: IncomingMessage): boolean {
  const given = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
  const digest = (text: string): Buffer => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(ADMIN_TOKEN ?? ""), digest(given));
}

type ListedBoard = { id: string; bytes: number; lastChange: number; connected: number; trashed: boolean };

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

/** Every board the relay holds, live and trashed: ids, sizes and times only, since it can read nothing else. */
async function listBoards(): Promise<ListedBoard[]> {
  const live = [...(await boardIdsIn(DATA_DIR))].map((id) => listed(id, metaPath(id), logPath(id), false));
  const trash = [...(await boardIdsIn(TRASH_DIR))].map((id) => listed(id, trashedMeta(id), trashedLog(id), true));
  return (await Promise.all([...live, ...trash])).filter((board) => board !== undefined);
}

/** Trashes a live board, sending its clients away first, or deletes a trashed one for good. False when there is neither. */
async function removeBoard(id: string): Promise<boolean> {
  return takeDown(id, async () => {
    if ((await modifiedAt(metaPath(id))) !== undefined) {
      await trashBoard(id);
      console.log(`Removed board ${id} on the operator's request`);
      return true;
    }
    if ((await trashedAt(id)) === undefined) return false;
    await deleteFromTrash(id);
    console.log(`Purged board ${id} from the trash on the operator's request`);
    return true;
  });
}

/**
 * The operator's calls: list boards, remove one, restore one. Wrong tokens are limited by address like wrong board
 * passwords, but counted apart from them.
 */
async function respondToAdmin(request: IncomingMessage, response: ServerResponse, id: string | undefined, restore: boolean): Promise<void> {
  const address = clientAddress(request);
  const answer = (status: number, body?: unknown): void => {
    response.writeHead(status, body === undefined ? ADMIN_HEADERS : { ...ADMIN_HEADERS, "content-type": "application/json" });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  };
  if (tooManyFailures(address, adminFailures)) return answer(429);
  if (!isAdmin(request)) {
    record(address, adminFailures);
    return answer(401);
  }
  const { method } = request;
  if (id === undefined) return method === "GET" ? answer(200, { boards: await listBoards() }) : answer(404);
  if (!BOARD_ID.test(id)) return answer(404);
  if (restore) return answer(method === "POST" && (await restoreBoard(id)) ? 204 : 404);
  return answer(method === "DELETE" && (await removeBoard(id)) ? 204 : 404);
}

async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const asset = Object.entries(STATIC_FILES).find(([suffix]) => path.endsWith(suffix))?.[1];
  const reading = request.method === "GET" || request.method === "HEAD";
  if (reading && asset) {
    response.writeHead(200, { ...BASE_HEADERS, "content-type": asset.type, "cache-control": "public, max-age=86400" });
    response.end(await readFile(join(DIST_DIR, asset.file)));
    return;
  }
  const font = FONTS.files.get(FONT_PATH.exec(path)?.[1] ?? "");
  if (reading && font) {
    const data = await readFile(font.path);
    response.writeHead(200, { ...BASE_HEADERS, "content-type": font.type, "cache-control": "public, max-age=31536000, immutable" });
    response.end(data);
    return;
  }
  if (reading && path.endsWith("/config")) {
    response.writeHead(200, { ...BASE_HEADERS, "content-type": "application/json", "cache-control": "no-cache" });
    response.end(
      JSON.stringify({
        createTokenRequired: CREATE_TOKENS.size > 0,
        boardRetentionDays: BOARD_RETENTION_DAYS,
        ...(NOTICE ? { notice: NOTICE } : {}),
        ...(MOVED_TO && new URL(MOVED_TO).host !== safeHost(request).toLowerCase() ? { movedTo: MOVED_TO } : {}),
        ...(PRIVACY_URL ? { privacyUrl: PRIVACY_URL } : {}),
        ...(FONTS.offered.length > 0 ? { fonts: FONTS.offered } : {}),
        ...(HANDWRITING_FONT ? { handwriting: HANDWRITING_FONT } : {}),
        ...(await liveVersion()),
      }),
    );
    return;
  }
  if (assistants && MCP_PATH.test(path)) return assistants.respond(request, response, clientAddress(request));
  const draft = assistants && DRAFT_PATH.exec(path);
  if (reading && draft) {
    const sealed = await assistants?.drafts.sealed(draft[1]);
    response.writeHead(sealed ? 200 : 404, { ...BASE_HEADERS, "cache-control": "no-store", ...(sealed ? { "content-type": "application/octet-stream" } : {}) });
    response.end(sealed);
    return;
  }
  const admin = ADMIN_TOKEN === undefined ? null : ADMIN_PATH.exec(path);
  if (admin) return respondToAdmin(request, response, admin[1], admin[2] !== undefined);
  if (!reading || !(path.endsWith("/") || path.endsWith("/index.html"))) {
    response.writeHead(404, BASE_HEADERS).end();
    return;
  }
  const html = await readFile(APP_FILE, "utf8");
  response.writeHead(200, {
    ...BASE_HEADERS,
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-cache",
    "content-security-policy": contentSecurityPolicy(html, safeHost(request)),
  });
  response.end(html);
}

await mkdir(DATA_DIR, { recursive: true });
await checkDisk();
setInterval(() => void checkDisk(), DISK_CHECK_MS).unref();

/** What AI assistants reach, if `MCP` is on. Otherwise drafts from a time when it was are deleted, since they were promised to expire. */
async function openToAssistants() {
  if (MCP === "off" || !PUBLIC_URL) {
    await rm(DRAFTS_DIR, { recursive: true, force: true });
    return undefined;
  }
  const drafts = await openDraftStore({ dir: DRAFTS_DIR, hasRoom: () => !diskFull() });
  await drafts.prune();
  const examples = await loadExamples(exampleDirs(import.meta.dirname));
  const { label, build } = await liveVersion();
  return { drafts, respond: mcpEndpoint({ address: PUBLIC_URL, drafts, examples, version: label ?? build ?? "unknown" }) };
}
const assistants = await openToAssistants();

/** The path of a request as the log may show it: without its query, and without what follows `drafts/`, a draft's id. */
function loggedPath(url = "/"): string {
  if (!URL.canParse(url, "http://localhost")) return "an address that is none";
  return new URL(url, "http://localhost").pathname.replace(/\/drafts\/.*$/, "/drafts/…");
}

const server = createServer((request, response) =>
  respond(request, response).catch((error: unknown) => {
    console.error(`Tafel: request for ${loggedPath(request.url)} failed`, error);
    if (!response.headersSent) response.writeHead(500, BASE_HEADERS);
    response.end();
  }),
);

const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
/**
 * When each socket's unanswered ping times out. A pong answers only once everything sent before the ping has arrived,
 * so the ping waits one heartbeat plus the time those bytes take at `MIN_RECEIVE_BYTES_PER_SECOND`.
 */
const pingDeadlines = new WeakMap<WebSocket, number>();
sockets.on("connection", (socket: WebSocket, request: IncomingMessage) => {
  socket.on("pong", () => pingDeadlines.delete(socket));
  socket.on("error", () => socket.terminate());
  handleConnection(socket, request);
});

/** The path a WebSocket is asked for, or nothing when the request names no address: anyone can send that. */
function upgradePath(url = "/"): string {
  try {
    return new URL(url, "http://localhost").pathname;
  } catch {
    return "";
  }
}

server.on("upgrade", (request, socket, head) => {
  if (!upgradePath(request.url).endsWith("/sync")) {
    socket.destroy();
    return;
  }
  if (!isSameOrigin(request)) {
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    return;
  }
  sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit("connection", ws, request));
});

setInterval(() => {
  forgetOldFailures();
  for (const socket of sockets.clients) {
    const deadline = pingDeadlines.get(socket);
    if (deadline === undefined) {
      pingDeadlines.set(socket, Date.now() + (socket.bufferedAmount / MIN_RECEIVE_BYTES_PER_SECOND) * 1000);
      socket.ping();
    } else if (Date.now() >= deadline) {
      socket.terminate();
    }
  }
}, HEARTBEAT_MS);

server.listen(PORT, HOST, () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : PORT;
  console.log(`Tafel listening on http://${HOST}:${port}`);
  keepRemovingInactiveBoards();
});
