import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { RawData, WebSocket } from "ws";
import { BOARD_ID, MAX_PRESENCE_BYTES, type ClientMessage, type Entry, type ServerMessage } from "../shared/protocol.ts";
import type { Limits } from "./limits.ts";
import { parseMessage, send } from "./messages.ts";
import { hashVerifier, type Client, type Room, type Rooms, type Slot } from "./rooms.ts";
import type { Settings } from "./settings.ts";

const HELLO_TIMEOUT_MS = 10_000;
/**
 * Bytes a connection may send before it has logged in: one hello, which is about 150 bytes plus the create token
 * (at most `MAX_CREATE_TOKEN` characters of up to 3 bytes each in UTF-8), with its frame header.
 */
const MAX_BYTES_BEFORE_LOGIN = 1024;

type Login = { room: Room; slot: Slot };
type Hello = Extract<ClientMessage, { t: "hello" }>;

/** Tells the client why it may not join, then closes the connection. */
function refuse(socket: WebSocket, reason: "denied" | "missing" | "limited" | "full"): undefined {
  send(socket, { t: reason });
  socket.close();
  return undefined;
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

/**
 * What the relay does with one `/sync` connection: checks its hello, lets it into its board's room, and from then on
 * stores and passes on what it sends, none of which the relay can read.
 */
export function connectionHandler(
  { createTokens, maxRoomBytes, maxBacklogBytes, fullGraceMs }: Settings,
  rooms: Rooms,
  limits: Limits,
): (socket: WebSocket, request: IncomingMessage) => void {
  /**
   * Encodes the message once and sends the same bytes to every other client, as a text frame like `send`. A client
   * whose unsent data would exceed its welcome plus `maxBacklogBytes` receives more slowly than the board changes: it
   * is disconnected, so the backlog cannot grow without bound, and resyncs when it reconnects.
   */
  function broadcast(room: Room, sender: Client, message: ServerMessage): void {
    const encoded = Buffer.from(JSON.stringify(message));
    for (const client of room.clients) {
      if (client === sender || client.socket.readyState !== client.socket.OPEN) continue;
      if (client.socket.bufferedAmount + encoded.length > client.welcomeBytes + maxBacklogBytes) client.socket.terminate();
      else client.socket.send(encoded, { binary: false });
    }
  }

  /** Answers `full` to an update that was not stored. The client may still compact; then it is disconnected, so a page that does not know `full` resyncs. */
  function refuseUpdate(client: Client): void {
    if (client.refused) return;
    client.refused = true;
    send(client.socket, { t: "full" });
    setTimeout(() => client.socket.close(1013, "full"), fullGraceMs).unref();
  }

  /** The name of the create token `token` is, if any. Compares with every token, each in constant time. */
  function createTokenName(token: string): string | undefined {
    const given = createHash("sha256").update(token).digest();
    let found: string | undefined;
    for (const [name, expected] of createTokens) {
      if (timingSafeEqual(expected, given)) found = name;
    }
    return found;
  }

  /** The room `hello` may join. Failures are counted again after loading, since many logins can wait for one load. */
  async function checkLogin(socket: WebSocket, address: string, hello: Hello, slot: Slot): Promise<Room | undefined> {
    const verifierHash = hashVerifier(hello.verifier);
    const creating = hello.create === true;
    const tokenName = creating ? createTokenName(typeof hello.token === "string" ? hello.token : "") : undefined;
    const allowed = creating && (createTokens.size === 0 || tokenName !== undefined);
    const hasRoom = allowed && !rooms.diskFull() && limits.mayCreateMore(address);
    const trashed = creating && (await rooms.inTrash(hello.board));
    const room = await rooms.open(hello.board, slot, verifierHash, hasRoom && !trashed, address, tokenName);
    if (limits.loginLimited(address, hello.board, creating)) return refuse(socket, "limited");
    if (!room && (!creating || trashed)) return refuse(socket, "missing");
    if (!room && allowed) return refuse(socket, "full");
    if (!room) {
      limits.wrongCreateToken(address);
      return refuse(socket, "denied");
    }
    if (!timingSafeEqual(room.verifierHash, verifierHash)) {
      limits.wrongPassword(address, hello.board);
      return refuse(socket, "denied");
    }
    return room;
  }

  /**
   * Checks a hello. On success the caller holds the returned slot and must leave it; otherwise the client was refused.
   * `reserve` is asked before the board is loaded whether the address has room for what it holds (see `Limits.hold`).
   */
  async function authenticate(socket: WebSocket, address: string, hello: Hello, reserve: (board: string, bytes: number) => boolean): Promise<Login | undefined> {
    if (typeof hello.board !== "string" || !BOARD_ID.test(hello.board) || typeof hello.verifier !== "string") return refuse(socket, "denied");
    const creating = hello.create === true;
    if (limits.loginLimited(address, hello.board, creating)) return refuse(socket, "limited");
    if (!rooms.has(hello.board) && (await rooms.storedWithAnotherPassword(hello.board, hashVerifier(hello.verifier)))) {
      if (limits.loginLimited(address, hello.board, creating)) return refuse(socket, "limited");
      limits.wrongPassword(address, hello.board);
      return refuse(socket, "denied");
    }
    if (!reserve(hello.board, await rooms.bytesOf(hello.board))) return refuse(socket, "full");
    if (rooms.takenDown(hello.board)) return refuse(socket, "missing");
    const slot = rooms.enter(hello.board);
    let room: Room | undefined;
    try {
      room = await checkLogin(socket, address, hello, slot);
    } finally {
      if (!room) void rooms.leave(hello.board, slot);
    }
    return room && { room, slot };
  }

  return (socket, request) => {
    const address = limits.addressOf(request);
    let login: Login | undefined;
    let client: Client | undefined;
    /** The board this connection counts for among what its address has open (see `Limits.hold`), until it closes. */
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

    let deleting = false;
    const handle = async (raw: RawData): Promise<void> => {
      if (deleting) return;
      const message = parseMessage(raw.toString());
      if (!message) {
        socket.close(1003, "invalid message");
        return;
      }
      if (!login || !client) {
        if (message.t !== "hello" || client) return;
        client = { socket, clientId: Number(message.client), welcomeBytes: 0 };
        const accepted = await authenticate(socket, address, message, (board, bytes) => {
          if (socket.readyState !== socket.OPEN || !limits.hasRoomFor(address, board, bytes)) return false;
          limits.hold(address, board, () => bytes);
          held = board;
          return true;
        });
        if (!accepted) return;
        if (rooms.takenDown(message.board)) refuse(socket, "missing");
        if (socket.readyState !== socket.OPEN) return rooms.leave(message.board, accepted.slot);
        if (accepted.room.failed) {
          socket.close(1011, "storage error");
          return rooms.leave(message.board, accepted.slot);
        }
        login = accepted;
        const { room: joined } = accepted;
        limits.release(address, joined.id);
        limits.hold(address, joined.id, () => joined.bytes);
        clearTimeout(helloTimer);
        request.socket.off("data", limitBeforeLogin);
        admit(login.room, client);
        return;
      }
      const { room } = login;
      if (room.failed || rooms.takenDown(room.id)) return;
      switch (message.t) {
        case "hello":
          break;
        case "update": {
          const data = String(message.data);
          const grown = room.bytes + data.length;
          if (client.refused || rooms.diskFull() || grown > maxRoomBytes || !limits.hasRoomFor(address, room.id, grown)) return refuseUpdate(client);
          const entry: Entry = { seq: ++room.lastSeq, data };
          room.bytes += data.length;
          room.entries.push(entry);
          room.lastChange = new Date();
          rooms.append(room, entry);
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
          rooms.rewrite(room);
          break;
        }
        case "flush": {
          if (typeof message.id !== "string" || message.id.length > 64 || client.refused) break;
          await room.writes;
          if (!room.failed && !rooms.takenDown(room.id)) send(socket, { t: "flushed", id: message.id });
          break;
        }
        case "delete": {
          deleting = true;
          const { slot } = login;
          login = undefined;
          room.clients.delete(client);
          const deletion = rooms.deleteForGood(room.id);
          await Promise.all([rooms.leave(room.id, slot), deletion]);
          send(socket, { t: "deleted" });
          send(socket, { t: "missing" });
          socket.close();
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
      if (held !== undefined) limits.release(address, held);
      if (!login || !client) return;
      const { room, slot } = login;
      room.clients.delete(client);
      broadcast(room, client, { t: "leave", client: client.clientId });
      void rooms.leave(room.id, slot);
    });
  };
}
