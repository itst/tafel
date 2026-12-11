import { createHash, timingSafeEqual } from "node:crypto";
import { appendFile, mkdir, open, readFile, rename, writeFile, type FileHandle } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { BOARD_ID, MAX_MESSAGE_BYTES, parseVersion, type ClientMessage, type Entry, type ServerMessage, type Version } from "../shared/protocol.ts";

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
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;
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
if (CREATE_TOKEN !== undefined && CREATE_TOKEN.length > MAX_CREATE_TOKEN) {
  throw new Error(`CREATE_TOKEN must be at most ${MAX_CREATE_TOKEN} characters, got ${CREATE_TOKEN.length}`);
}
const BOARD_RETENTION_DAYS = Number(process.env.MAX_AGE_DAYS ?? 7);
if (!Number.isInteger(BOARD_RETENTION_DAYS) || BOARD_RETENTION_DAYS < 1) {
  throw new Error(`MAX_AGE_DAYS must be a whole number of days, got "${process.env.MAX_AGE_DAYS}"`);
}

type Room = {
  id: string;
  verifierHash: Buffer;
  entries: Entry[];
  lastSeq: number;
  clients: Set<Client>;
  writes: Promise<void>;
  /** The log, open for appending while the room is loaded; opened on the first append. */
  log?: FileHandle;
  /** Log lines waiting for the next append, so updates arriving together are written at once. */
  unwritten: string[];
};
/** `welcomeBytes` is the size of the welcome it was sent, which may still be waiting to go out on top of its backlog. */
type Client = { socket: WebSocket; clientId: number; awareness?: string; welcomeBytes: number };

const rooms = new Map<string, Promise<Room | undefined>>();
const failures = new Map<string, number[]>();

const metaPath = (id: string): string => join(DATA_DIR, `${id}.json`);
const logPath = (id: string): string => join(DATA_DIR, `${id}.log`);
const hashVerifier = (verifier: string): Buffer => createHash("sha256").update(Buffer.from(verifier, "base64")).digest();

/** A room holding `entries`, with no one connected and nothing waiting to be written. */
function newRoom(id: string, verifierHash: Buffer, entries: Entry[]): Room {
  return {
    id,
    verifierHash,
    entries,
    lastSeq: entries.reduce((max, entry) => Math.max(max, entry.seq), 0),
    clients: new Set(),
    writes: Promise.resolve(),
    unwritten: [],
  };
}

async function loadRoom(id: string): Promise<Room | undefined> {
  let meta: { verifierHash: string };
  try {
    meta = JSON.parse(await readFile(metaPath(id), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const log = await readFile(logPath(id), "utf8");
  const lines = log.split("\n").filter(Boolean);
  const entries = lines.map(parseEntry).filter((entry): entry is Entry => entry !== undefined);
  const room = newRoom(id, Buffer.from(meta.verifierHash, "hex"), entries);
  if (entries.length < lines.length) {
    console.warn(`Room ${id}: dropped ${lines.length - entries.length} unreadable log line(s)`);
    rewriteLog(room);
  } else if (log.length > 0 && !log.endsWith("\n")) {
    persist(room, () => appendFile(logPath(id), "\n"));
  }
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

/** Replaces the log file with the room's entries, atomically; lines still waiting are part of those entries. */
function rewriteLog(room: Room): void {
  const content = room.entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
  const target = logPath(room.id);
  room.unwritten = [];
  persist(room, async () => {
    await closeLog(room);
    await writeFile(`${target}.tmp`, content);
    await rename(`${target}.tmp`, target);
  });
}

/** Returns the loaded room, creating it when allowed; creation happens synchronously after the load so it cannot race. */
async function openRoom(id: string, verifierHash: Buffer, create: boolean): Promise<Room | undefined> {
  for (;;) {
    let pending = rooms.get(id);
    if (!pending) {
      const loading = loadRoom(id);
      pending = loading;
      rooms.set(id, loading);
      loading.catch(() => {
        if (rooms.get(id) === loading) rooms.delete(id);
      });
    }
    const room = await pending;
    if (room) return room;
    if (rooms.get(id) !== pending) continue;
    if (!create) {
      rooms.delete(id);
      return undefined;
    }
    const created = newRoom(id, verifierHash, []);
    rooms.set(id, Promise.resolve(created));
    persist(created, async () => {
      await writeFile(logPath(id), "");
      await writeFile(metaPath(id), JSON.stringify({ verifierHash: verifierHash.toString("hex"), createdAt: Date.now() }));
    });
    return created;
  }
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

function persist(room: Room, write: () => Promise<void>): void {
  room.writes = room.writes.then(write).catch((error: unknown) => console.error(`Writing room ${room.id} failed`, error));
}

function closeRoomIfIdle(room: Room): void {
  if (room.clients.size > 0) return;
  void room.writes.then(async () => {
    const current = rooms.get(room.id);
    if (room.clients.size === 0 && current && (await current) === room) {
      rooms.delete(room.id);
      persist(room, () => closeLog(room));
    }
  });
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

function clientAddress(request: IncomingMessage): string {
  const forwarded = request.headers["x-forwarded-for"];
  const address =
    TRUST_PROXY && typeof forwarded === "string" ? forwarded.split(",")[0].trim() : (request.socket.remoteAddress ?? "unknown");
  return rateLimitKey(address);
}

function forgetOldFailures(): void {
  for (const address of failures.keys()) {
    const recent = recentFailures(address);
    if (recent.length === 0) failures.delete(address);
    else failures.set(address, recent);
  }
}

function recentFailures(address: string): number[] {
  const now = Date.now();
  return (failures.get(address) ?? []).filter((time) => now - time < FAILURE_WINDOW_MS);
}

function tooManyFailures(address: string): boolean {
  return recentFailures(address).length >= MAX_FAILURES;
}

function recordFailure(address: string): void {
  failures.set(address, [...recentFailures(address), Date.now()]);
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
  let room: Room | undefined;
  let client: Client | undefined;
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
    if (!room || !client) {
      if (message.t !== "hello" || client) return;
      client = { socket, clientId: Number(message.client), welcomeBytes: 0 };
      room = await authenticate(socket, address, message);
      if (!room) return;
      clearTimeout(helloTimer);
      request.socket.off("data", limitBeforeLogin);
      admit(room, client);
      return;
    }
    switch (message.t) {
      case "update": {
        const entry: Entry = { seq: ++room.lastSeq, data: String(message.data) };
        room.entries.push(entry);
        appendEntry(room, entry);
        send(socket, { t: "ack", seq: entry.seq });
        broadcast(room, client, { t: "update", ...entry });
        break;
      }
      case "awareness":
        client.awareness = String(message.data);
        broadcast(room, client, { t: "awareness", data: client.awareness });
        break;
      case "compact": {
        const upTo = Number(message.upTo);
        if (!(upTo > 0 && upTo <= room.lastSeq)) break;
        room.entries = [{ seq: upTo, data: String(message.data) }, ...room.entries.filter((entry) => entry.seq > upTo)];
        rewriteLog(room);
        break;
      }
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
    if (!room || !client) return;
    room.clients.delete(client);
    broadcast(room, client, { t: "leave", client: client.clientId });
    closeRoomIfIdle(room);
  });
}

async function authenticate(
  socket: WebSocket,
  address: string,
  hello: Extract<ClientMessage, { t: "hello" }>,
): Promise<Room | undefined> {
  if (!BOARD_ID.test(String(hello.board)) || typeof hello.verifier !== "string" || tooManyFailures(address)) {
    return refuse(socket, "denied");
  }
  const verifierHash = hashVerifier(hello.verifier);
  const mayCreate = hello.create === true && (!CREATE_TOKEN || tokenMatches(String(hello.token ?? "")));
  const room = await openRoom(hello.board, verifierHash, mayCreate);
  if (!room && hello.create === true) {
    recordFailure(address);
    return refuse(socket, "denied");
  }
  if (!room) return refuse(socket, "missing");
  if (!timingSafeEqual(room.verifierHash, verifierHash)) {
    recordFailure(address);
    closeRoomIfIdle(room);
    return refuse(socket, "denied");
  }
  return room;
}

/** Tells the client why it may not join, then closes the connection. */
function refuse(socket: WebSocket, reason: "denied" | "missing"): undefined {
  send(socket, { t: reason });
  socket.close();
  return undefined;
}

function tokenMatches(token: string): boolean {
  const expected = createHash("sha256").update(CREATE_TOKEN ?? "").digest();
  return timingSafeEqual(expected, createHash("sha256").update(token).digest());
}

function admit(room: Room, client: Client): void {
  room.clients.add(client);
  const awareness = [...room.clients].flatMap((other) => (other !== client && other.awareness ? [other.awareness] : []));
  const welcome = JSON.stringify({ t: "welcome", entries: room.entries, awareness } satisfies ServerMessage);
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

async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const asset = Object.entries(STATIC_FILES).find(([suffix]) => path.endsWith(suffix))?.[1];
  if (request.method === "GET" && asset) {
    response.writeHead(200, { ...BASE_HEADERS, "content-type": asset.type, "cache-control": "public, max-age=86400" });
    response.end(await readFile(join(DIST_DIR, asset.file)));
    return;
  }
  if (request.method === "GET" && path.endsWith("/config")) {
    response.writeHead(200, { ...BASE_HEADERS, "content-type": "application/json", "cache-control": "no-cache" });
    response.end(
      JSON.stringify({ createTokenRequired: Boolean(CREATE_TOKEN), boardRetentionDays: BOARD_RETENTION_DAYS, ...(await liveVersion()) }),
    );
    return;
  }
  if (request.method !== "GET" || !(path.endsWith("/") || path.endsWith("/index.html"))) {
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

const server = createServer((request, response) =>
  respond(request, response).catch((error: unknown) => {
    console.error(`Tafel: request for ${request.url} failed`, error);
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
  handleConnection(socket, request);
});

server.on("upgrade", (request, socket, head) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (!path.endsWith("/sync")) {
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
});
