import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { join, resolve } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { MAX_MESSAGE_BYTES } from "../shared/protocol.ts";
import { connectionHandler } from "./connections.ts";
import { openDraftStore } from "./draftStore.ts";
import { exampleDirs, loadExamples } from "./examples.ts";
import { findFonts, findHandwriting, type Fonts } from "./fonts.ts";
import { openLimits } from "./limits.ts";
import { mcpEndpoint } from "./mcp.ts";
import { BASE_HEADERS, isSameOrigin, liveVersion, loggedPath, requestHandler, type Assistants } from "./requests.ts";
import { openRooms } from "./rooms.ts";
import { readSettings, type Settings } from "./settings.ts";

const DISK_CHECK_MS = 5000;
const MIN_RECEIVE_BYTES_PER_SECOND = 128 * 1024;

/** The bundle sits next to the page it serves; run from source, the page is in `../dist`. */
function defaultDistDir(here: string): string {
  return existsSync(join(here, "index.html")) ? here : resolve(here, "../dist");
}

/** What AI assistants reach, if the relay is open to them. Otherwise drafts from a time when it was are deleted, since they were promised to expire. */
async function openToAssistants({ dataDir, distDir, assistants, publicUrl }: Settings, hasRoom: () => boolean): Promise<Assistants | undefined> {
  const dir = join(dataDir, "drafts");
  if (!assistants || !publicUrl) {
    await rm(dir, { recursive: true, force: true });
    return undefined;
  }
  const drafts = await openDraftStore({ dir, hasRoom });
  await drafts.prune();
  const examples = await loadExamples(exampleDirs(import.meta.dirname));
  const { label, build } = await liveVersion(distDir);
  return { drafts, respond: mcpEndpoint({ address: publicUrl, drafts, examples, version: label ?? build ?? "unknown" }) };
}

/** The path a WebSocket is asked for, or nothing when the request names no address: anyone can send that. */
function upgradePath(url = "/"): string {
  try {
    return new URL(url, "http://localhost").pathname;
  } catch {
    return "";
  }
}

const settings = readSettings(process.env, defaultDistDir(import.meta.dirname));
const fonts: Fonts = settings.fontsDir ? await findFonts(settings.fontsDir, console.log) : { offered: [], files: new Map() };
const handwriting = await findHandwriting(join(settings.distDir, "handwriting"), fonts.files);
const limits = openLimits(settings);
const rooms = openRooms(settings, (address) => limits.created(address));

await mkdir(settings.dataDir, { recursive: true });
await rooms.checkDisk();
setInterval(() => void rooms.checkDisk(), DISK_CHECK_MS).unref();

const assistants = await openToAssistants(settings, () => !rooms.diskFull());
const respond = requestHandler(settings, { rooms, limits, fonts, handwriting, assistants });
const connect = connectionHandler(settings, rooms, limits);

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
  connect(socket, request);
});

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
  limits.forgetOld();
  for (const socket of sockets.clients) {
    const deadline = pingDeadlines.get(socket);
    if (deadline === undefined) {
      pingDeadlines.set(socket, Date.now() + (socket.bufferedAmount / MIN_RECEIVE_BYTES_PER_SECOND) * 1000);
      socket.ping();
    } else if (Date.now() >= deadline) {
      socket.terminate();
    }
  }
}, settings.heartbeatMs);

/**
 * Looks for inactive boards every `pruneIntervalMs`, never twice at once. The first look waits as long, so that
 * boards open during a restart are in use again by then.
 */
function keepRemovingInactiveBoards(): void {
  setTimeout(async () => {
    await rooms.removeInactive().catch((error: unknown) => console.error("Looking for inactive boards failed", error));
    await rooms.purgeTrash().catch((error: unknown) => console.error("Emptying the trash failed", error));
    await assistants?.drafts.prune().catch((error: NodeJS.ErrnoException) => console.error(`Deleting expired drafts failed: ${error.code}`));
    keepRemovingInactiveBoards();
  }, settings.pruneIntervalMs);
}

server.listen(settings.port, settings.host, () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : settings.port;
  console.log(`Tafel listening on http://${settings.host}:${port}`);
  keepRemovingInactiveBoards();
});
