import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WebSocket } from "ws";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectionHandler } from "../server/connections.ts";
import { openLimits } from "../server/limits.ts";
import { openRooms } from "../server/rooms.ts";
import { readSettings } from "../server/settings.ts";
import { boardId, connect, startRelay, verifierOf, writeBoard } from "./relay";

const LARGE = "x".repeat(1024 * 1024);

/** A connection that keeps what it is sent as it is sent, before anything is copied for the network. */
class Socket extends EventEmitter {
  readonly OPEN = 1;
  readyState = this.OPEN;
  readonly bufferedAmount = 0;
  readonly sent: (string | Buffer)[] = [];
  send(data: string | Buffer): void { this.sent.push(data); }
  close(): void {
    if (this.readyState !== this.OPEN) return;
    this.readyState = 3;
    this.emit("close");
  }
  terminate(): void { this.close(); }
}

describe("a welcome", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "tafel-welcome-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("sends everyone who joins the same bytes of a large entry instead of a copy each", async () => {
    const settings = readSettings({ DATA_DIR: dir }, dir);
    const handle = connectionHandler(settings, openRooms(settings, () => undefined), openLimits(settings));
    const board = boardId();
    await writeBoard(dir, board, "secret", `${JSON.stringify({ seq: 1, data: LARGE })}\n`);
    const joinAs = async (client: number): Promise<Socket> => {
      const socket = new Socket();
      const transport = Object.assign(new EventEmitter(), { remoteAddress: "127.0.0.1" });
      handle(socket as unknown as WebSocket, { socket: transport, headers: {} } as unknown as IncomingMessage);
      socket.emit("message", Buffer.from(JSON.stringify({ t: "hello", board, verifier: verifierOf("secret"), client, create: false })));
      await vi.waitFor(() => expect(socket.sent).not.toHaveLength(0));
      return socket;
    };
    const largeParts = ({ sent }: Socket): (string | Buffer)[] => sent.filter((part) => part.length >= LARGE.length);
    const [first, second] = [await joinAs(1), await joinAs(2)];
    expect(largeParts(first)).toHaveLength(1);
    expect(largeParts(first)[0]).toBeInstanceOf(Buffer);
    expect(largeParts(second)[0]).toBe(largeParts(first)[0]);
    first.close();
    second.close();
  });

  it("arrives as one message with every entry in order, whatever their sizes", async () => {
    const relay = await startRelay();
    try {
      const board = boardId();
      const entries = ["ä\"\\", LARGE, ...Array.from({ length: 3000 }, (_, i) => `small-${i}`), LARGE, "last"].map((data, i) => ({ seq: i + 1, data }));
      await writeBoard(relay.dataDir, board, "secret", entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
      const client = await connect(relay.port, { board, verifier: verifierOf("secret") });
      expect(await client.next()).toEqual({ t: "welcome", entries, awareness: [], lastChange: expect.any(Number) });
      client.socket.close();
    } finally {
      await relay.stop();
    }
  });
});
