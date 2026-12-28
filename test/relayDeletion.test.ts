import { EventEmitter } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WebSocket } from "ws";
import { expect, it, vi } from "vitest";
import { connectionHandler } from "../server/connections.ts";
import { openLimits } from "../server/limits.ts";
import { openRooms } from "../server/rooms.ts";
import { readSettings } from "../server/settings.ts";
import type { ServerMessage } from "../shared/protocol.ts";

vi.mock("node:fs/promises", async (load) => {
  const fs = await load<typeof import("node:fs/promises")>();
  return { ...fs, rm: vi.fn(fs.rm) };
});

class Socket extends EventEmitter {
  readonly OPEN = 1;
  readyState = this.OPEN;
  readonly messages: ServerMessage[] = [];
  private fragments = "";
  send(data: string | Buffer, { fin = true }: { fin?: boolean } = {}): void {
    this.fragments += data.toString();
    if (!fin) return;
    this.messages.push(JSON.parse(this.fragments) as ServerMessage);
    this.fragments = "";
  }
  close(): void {
    if (this.readyState !== this.OPEN) return;
    this.readyState = 3;
    this.emit("close");
  }
  terminate(): void { this.close(); }
}

it.each([
  { name: "does not confirm deletion when removal of the metadata fails", fails: true },
  { name: "confirms deletion only after the files are gone", fails: false },
])("$name", async ({ fails }) => {
  const dir = await mkdtemp(join(tmpdir(), "tafel-delete-"));
  const settings = readSettings({ DATA_DIR: dir }, dir);
  const limits = openLimits(settings);
  const rooms = openRooms(settings, () => undefined);
  const handle = connectionHandler(settings, rooms, limits);
  const board = crypto.randomUUID();
  const hello = { t: "hello", board, verifier: "secret", client: 1, create: true };
  const login = async (socket: Socket, create: boolean): Promise<void> => {
    const transport = Object.assign(new EventEmitter(), { remoteAddress: "127.0.0.1" });
    handle(socket as unknown as WebSocket, { socket: transport, headers: {} } as unknown as IncomingMessage);
    socket.emit("message", Buffer.from(JSON.stringify({ ...hello, create })));
    await vi.waitFor(() => expect(socket.messages[0]?.t).toBe("welcome"));
  };
  const asking = new Socket();
  const reconnect = new Socket();
  try {
    await login(asking, true);
    asking.emit("message", Buffer.from(JSON.stringify({ t: "update", data: "payload" })));
    asking.emit("message", Buffer.from(JSON.stringify({ t: "flush", id: "handover" })));
    await vi.waitFor(() => expect(asking.messages).toContainEqual({ t: "flushed", id: "handover" }));
    expect(await readFile(join(dir, `${board}.log`), "utf8")).toContain("payload");
    if (fails) vi.mocked(rm).mockRejectedValueOnce(new Error("Read-only filesystem"));
    asking.emit("message", Buffer.from(JSON.stringify({ t: "delete" })));
    await vi.waitFor(() => expect(asking.readyState).toBe(3));
    if (fails) {
      expect(asking.messages.map((message) => message.t)).not.toContain("deleted");
      expect(asking.messages.map((message) => message.t)).not.toContain("missing");
      await login(reconnect, false);
    } else {
      expect(asking.messages.map((message) => message.t)).toContain("deleted");
      expect((await readdir(dir)).filter((file) => file.startsWith(board))).toEqual([]);
    }
  } finally {
    asking.close();
    reconnect.close();
    await rm(dir, { recursive: true, force: true });
  }
});
