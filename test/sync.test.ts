import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import { toBase64 } from "../src/base64";
import { deriveKeys, encrypt, type BoardKeys } from "../src/crypto";
import { SyncClient, type SyncStatus } from "../src/sync";
import { TAB_ORIGIN } from "../src/tabSync";
import { boardId, connect, startRelay, verifierOf, type Relay } from "./relay";

let relay: Relay;
let keys: BoardKeys;
const clients: SyncClient[] = [];

beforeAll(async () => {
  keys = await deriveKeys("correct horse battery", "11111111-1111-1111-1111-111111111111");
});

beforeEach(async () => {
  relay = await startRelay();
  vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
});

afterEach(async () => {
  for (const client of clients.splice(0)) client.destroy();
  vi.unstubAllGlobals();
  await relay.stop();
});

type Peer = { doc: Y.Doc; client: SyncClient; statuses: SyncStatus[] };

function peer(board: string, create: boolean, doc = new Y.Doc()): Peer {
  const statuses: SyncStatus[] = [];
  const client = new SyncClient(board, doc, new Awareness(doc), keys, create ? "" : undefined, (status) =>
    statuses.push(status),
  );
  clients.push(client);
  return { doc, client, statuses };
}

const text = (doc: Y.Doc): string => doc.getText("t").toString();
const logLines = async (board: string): Promise<string[]> =>
  (await readFile(join(relay.dataDir, `${board}.log`), "utf8")).split("\n").filter(Boolean);

describe("SyncClient with the relay", () => {
  it("shares a board and delivers edits to a second client", async () => {
    const board = boardId();
    const a = peer(board, true);
    a.doc.getText("t").insert(0, "hello");
    await a.client.ready;
    const b = peer(board, false);
    await b.client.ready;
    await vi.waitFor(() => expect(text(b.doc)).toBe("hello"));
    a.doc.getText("t").insert(5, " world");
    await vi.waitFor(() => expect(text(b.doc)).toBe("hello world"));
  });

  it("sends edits made while offline once connected", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    const offline = new Y.Doc();
    Y.applyUpdate(offline, Y.encodeStateAsUpdate(a.doc));
    offline.getText("t").insert(0, "offline edit");
    const b = peer(board, false, offline);
    await b.client.ready;
    await vi.waitFor(() => expect(text(a.doc)).toBe("offline edit"));
  });

  it("rejects a wrong password", async () => {
    const board = boardId();
    await peer(board, true).client.ready;
    const statuses: SyncStatus[] = [];
    const doc = new Y.Doc();
    const wrong = await deriveKeys("wrong password!!", board);
    const intruder = new SyncClient(board, doc, new Awareness(doc), wrong, undefined, (s) => statuses.push(s));
    clients.push(intruder);
    await expect(intruder.ready).rejects.toBe("denied");
  });

  it("batches rapid edits into few log entries", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    const b = peer(board, false);
    await b.client.ready;
    const before = (await logLines(board)).length;
    for (let i = 0; i < 50; i++) a.doc.getText("t").insert(i, "x");
    await vi.waitFor(() => expect(text(b.doc)).toBe("x".repeat(50)));
    expect((await logLines(board)).length - before).toBeLessThanOrEqual(2);
  });

  it("uploads changes received from another tab, in case that tab is offline", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(a.doc));
    other.getText("t").insert(0, "from another tab");
    Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(other), TAB_ORIGIN);
    const b = peer(board, false);
    await b.client.ready;
    await vi.waitFor(() => expect(text(b.doc)).toBe("from another tab"));
  });

  it("compacts a long log when joining", async () => {
    const board = boardId();
    const a = peer(board, true);
    a.doc.getText("t").insert(0, "start");
    await a.client.ready;
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(1));
    a.client.destroy();
    const source = new Y.Doc();
    Y.applyUpdate(source, Y.encodeStateAsUpdate(a.doc));
    const updates: Uint8Array[] = [];
    source.on("update", (update: Uint8Array) => updates.push(update));
    for (let i = 0; i < 250; i++) source.getText("t").insert(0, "y");
    const lines = await logLines(board);
    const appended = await Promise.all(
      updates.map(async (update, i) =>
        JSON.stringify({ seq: lines.length + i + 1, data: toBase64(await encrypt(keys.key, update as Uint8Array<ArrayBuffer>)) }),
      ),
    );
    await relay.restart();
    vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
    await writeFile(join(relay.dataDir, `${board}.log`), [...lines, ...appended].map((line) => `${line}\n`).join(""));

    const b = peer(board, false);
    await b.client.ready;
    expect(text(b.doc)).toBe(`${"y".repeat(250)}start`);
    await vi.waitFor(async () => expect((await logLines(board)).length).toBeLessThan(5));
    const c = peer(board, false);
    await c.client.ready;
    expect(text(c.doc)).toBe(`${"y".repeat(250)}start`);
  });

  /** Restarts the relay after `meanwhile`, and waits until `client` noticed. */
  const restartRelay = async ({ statuses }: Peer, meanwhile: () => Promise<void> = async () => {}): Promise<void> => {
    statuses.length = 0;
    await meanwhile();
    await relay.restart();
    vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
    await vi.waitFor(() => expect(statuses).toContain("offline"));
  };

  it("reconnects by itself after the relay restarted and sends what was edited meanwhile", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    await restartRelay(a);
    a.doc.getText("t").insert(0, "written offline");
    await vi.waitFor(() => expect(a.client.status).toBe("online"), 5000);
    const b = peer(board, false);
    await b.client.ready;
    await vi.waitFor(() => expect(text(b.doc)).toBe("written offline"));
  });

  it("does not create a board again that the server deleted", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    await vi.waitFor(async () => expect(await readFile(join(relay.dataDir, `${board}.json`), "utf8")).not.toBe(""));
    await restartRelay(a, async () => {
      for (const suffix of ["json", "log"]) await rm(join(relay.dataDir, `${board}.${suffix}`));
    });
    await vi.waitFor(() => expect(["online", "missing"]).toContain(a.client.status), 5000);
    expect(a.client.status).toBe("missing");
  });

  it("keeps trying while the server limits logins from this address", async () => {
    const board = boardId();
    await peer(board, true).client.ready;
    const wrong = { board, verifier: verifierOf("wrong") };
    for (let i = 0; i < 10; i++) {
      const stranger = await connect(relay.port, wrong);
      await stranger.next();
    }
    const b = peer(board, false);
    await expect(b.client.ready).rejects.toBe("limited");
    await vi.waitFor(() => expect(b.client.status).toBe("limited"));
    expect((b.client as unknown as { closed: boolean }).closed).toBe(false);
  });

  it("stores nothing when a board is opened again without changes, also after something was deleted", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    a.doc.getText("t").insert(0, "hello");
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(1));
    a.doc.getText("t").delete(0, 2);
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(2));
    a.client.destroy();
    await peer(board, false, a.doc).client.ready;
    await new Promise((done) => setTimeout(done, 200));
    expect(await logLines(board)).toHaveLength(2);
  });

  it("sends deletions made while offline", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    a.doc.getText("t").insert(0, "hello");
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(1));
    a.client.destroy();
    a.doc.getText("t").delete(0, 4);
    await peer(board, false, a.doc).client.ready;
    const b = peer(board, false);
    await vi.waitFor(() => expect(text(b.doc)).toBe("o"));
  });
});
