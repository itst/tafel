import { readFile, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import { toBase64 } from "../src/base64";
import { deriveKeys, encrypt, type BoardKeys } from "../src/sharing/crypto";
import { SyncClient, type SyncStatus } from "../src/sharing/sync";
import { TAB_ORIGIN } from "../src/board/tabSync";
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

function peer(board: string, create: boolean, doc = new Y.Doc(), shouldHold: () => boolean = () => false): Peer {
  const statuses: SyncStatus[] = [];
  const client = new SyncClient(
    board,
    doc,
    new Awareness(doc),
    keys,
    create ? "" : undefined,
    (status) => statuses.push(status),
    shouldHold,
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

  it("still sends the last changes when the board is closed right after them", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    const b = peer(board, false);
    await b.client.ready;
    a.doc.getText("t").insert(0, "last words");
    a.client.destroy();
    await vi.waitFor(() => expect(text(b.doc)).toBe("last words"));
  });

  it("stops waiting for the relay when it is destroyed", async () => {
    const a = peer(boardId(), true);
    a.client.destroy();
    await expect(a.client.ready).rejects.toBe("offline");
  });

  it("keeps back what private writing holds when the board is closed", async () => {
    const board = boardId();
    const a = peer(board, true, new Y.Doc(), () => true);
    await a.client.ready;
    const b = peer(board, false);
    await b.client.ready;
    a.doc.getText("t").insert(0, "private");
    a.client.destroy();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(text(b.doc)).toBe("");
  });

  it("is not ready to share a board whose content the relay did not take", async () => {
    await relay.stop();
    relay = await startRelay({ env: { MAX_ROOM_BYTES: "10" } });
    vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
    const a = peer(boardId(), true);
    a.doc.getText("t").insert(0, "too much for this relay");
    await expect(a.client.ready).rejects.toBe("full");
  });

  it("is ready once the relay confirmed the board's content", async () => {
    const board = boardId();
    const a = peer(board, true);
    a.doc.getText("t").insert(0, "hello");
    await a.client.ready;
    const reader = await connect(relay.port, { board, verifier: toBase64(keys.verifier) });
    expect((await reader.next()).entries).toHaveLength(1);
    reader.socket.close();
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

  const UNREADABLE = "A".repeat(44);

  /** Stores an update nobody can decrypt, as a broken or foreign client with the password could. */
  const storeUnreadable = async (board: string): Promise<void> => {
    const raw = await connect(relay.port, { board, verifier: toBase64(keys.verifier), client: 2 ** 31 });
    expect((await raw.next()).t).toBe("welcome");
    raw.send({ t: "update", data: UNREADABLE });
    // Peers in the room may be heard first: one destroyed just before leaving, live ones sending presence or updates.
    let reply = await raw.next();
    for (let skipped = 0; reply.t !== "ack" && skipped < 20; skipped++) reply = await raw.next();
    expect(reply.t).toBe("ack");
    raw.socket.close();
    await raw.closed;
  };

  it("joins a board whose log holds an entry it cannot read, and removes that entry from the log", async () => {
    const board = boardId();
    const a = peer(board, true);
    a.doc.getText("t").insert(0, "start");
    await a.client.ready;
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(1));
    a.client.destroy();
    await storeUnreadable(board);
    await vi.waitFor(async () => expect((await logLines(board)).join()).toContain(UNREADABLE));

    const b = peer(board, false);
    await b.client.ready;
    expect(text(b.doc)).toBe("start");
    await vi.waitFor(async () => {
      const lines = await logLines(board);
      expect(lines).toHaveLength(1);
      expect(lines[0]).not.toContain(UNREADABLE);
    });
    expect(b.statuses).not.toContain("offline");
    const c = peer(board, false);
    await c.client.ready;
    expect(text(c.doc)).toBe("start");
  });

  it("stays online when an update arrives that it cannot read, and keeps receiving the ones after it", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    const b = peer(board, false);
    await b.client.ready;
    await storeUnreadable(board);
    a.doc.getText("t").insert(0, "after");
    await vi.waitFor(() => expect(text(b.doc)).toBe("after"));
    expect([...a.statuses, ...b.statuses]).not.toContain("offline");
    await vi.waitFor(async () => expect((await logLines(board)).join()).not.toContain(UNREADABLE));
    const c = peer(board, false);
    await c.client.ready;
    expect(text(c.doc)).toBe("after");
  });

  it("keeps a change the relay had no room for, says so, and delivers it by compacting the log", async () => {
    await relay.stop();
    relay = await startRelay({ env: { MAX_ROOM_BYTES: "150" } });
    vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
    const board = boardId();
    const a = peer(board, true);
    a.doc.getText("t").insert(0, "1");
    await a.client.ready;
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(1));
    a.doc.getText("t").insert(1, "2");
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(2));
    a.doc.getText("t").insert(2, "3");
    await vi.waitFor(() => expect(a.statuses).toContain("full"));
    expect(a.client.status).toBe("full");
    expect(a.statuses).not.toContain("offline");
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(1));
    a.doc.getText("t").insert(3, "4");
    const b = peer(board, false);
    await b.client.ready;
    expect(text(b.doc)).toBe("123");
  });

  it("reports a relay that has no room for a new board", async () => {
    await relay.stop();
    relay = await startRelay({ env: { MAX_NEW_BOARDS_PER_HOUR: "1" } });
    vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
    await peer(boardId(), true).client.ready;
    await expect(peer(boardId(), true).client.ready).rejects.toBe("full");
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

  describe("holding changes back", () => {
    const pause = (ms = 400): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    /** A board with client `a`, and client `b` that holds while `hold.on`. */
    const pair = async (): Promise<{ board: string; a: Peer; b: Peer; hold: { on: boolean } }> => {
      const board = boardId();
      const a = peer(board, true);
      a.doc.getText("t").insert(0, "start");
      await a.client.ready;
      const hold = { on: false };
      const b = peer(board, false, new Y.Doc(), () => hold.on);
      await b.client.ready;
      await vi.waitFor(() => expect(text(b.doc)).toBe("start"));
      return { board, a, b, hold };
    };

    it("keeps a held client's note from the other client until release, then delivers it", async () => {
      const { a, b, hold } = await pair();
      b.doc.getText("t").insert(5, " sent");
      hold.on = true;
      b.client.holdChanged();
      b.doc.getText("t").insert(0, "held ");
      await vi.waitFor(() => expect(text(a.doc)).toBe("start sent"));
      await pause();
      expect(text(a.doc)).toBe("start sent");
      hold.on = false;
      b.client.holdChanged();
      await vi.waitFor(() => expect(text(a.doc)).toBe("held start sent"));
    });

    it("holds a change made before anyone announced the hold", async () => {
      const { a, b, hold } = await pair();
      hold.on = true;
      b.doc.getText("t").insert(0, "held ");
      await pause();
      expect(text(a.doc)).toBe("start");
    });

    it("still delivers the other client's changes to a held client", async () => {
      const { a, b, hold } = await pair();
      hold.on = true;
      b.client.holdChanged();
      b.doc.getText("t").insert(0, "mine ");
      a.doc.getText("t").insert(5, " theirs");
      await vi.waitFor(() => expect(text(b.doc)).toBe("mine start theirs"));
      expect(text(a.doc)).toBe("start theirs");
    });

    it("sends nothing at login from a browser reopened during a hold, and everything at release", async () => {
      const board = boardId();
      const a = peer(board, true);
      a.doc.getText("t").insert(0, "start");
      await a.client.ready;
      const reopened = new Y.Doc();
      Y.applyUpdate(reopened, Y.encodeStateAsUpdate(a.doc));
      reopened.getText("t").insert(0, "unsent ");
      const hold = { on: true };
      const b = peer(board, false, reopened, () => hold.on);
      await b.client.ready;
      await pause();
      expect(text(a.doc)).toBe("start");
      hold.on = false;
      b.client.holdChanged();
      await vi.waitFor(() => expect(text(a.doc)).toBe("unsent start"));
    });

    it("keeps holding across a reconnect", async () => {
      const { a, b, hold } = await pair();
      hold.on = true;
      b.client.holdChanged();
      b.doc.getText("t").insert(0, "held ");
      await restartRelay(b);
      await vi.waitFor(() => expect(b.statuses.at(-1)).toBe("online"), { timeout: 5000 });
      await vi.waitFor(() => expect(a.statuses.at(-1)).toBe("online"), { timeout: 5000 });
      await pause();
      expect(text(a.doc)).toBe("start");
      hold.on = false;
      b.client.holdChanged();
      await vi.waitFor(() => expect(text(a.doc)).toBe("held start"));
    });

    it("never compacts while holding", async () => {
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

      const reopened = new Y.Doc();
      Y.applyUpdate(reopened, Y.encodeStateAsUpdate(a.doc));
      reopened.getText("t").insert(0, "held ");
      const hold = { on: true };
      const b = peer(board, false, reopened, () => hold.on);
      await b.client.ready;
      await pause();
      expect(await logLines(board)).toHaveLength(251);
      hold.on = false;
      b.client.holdChanged();
      await vi.waitFor(async () => expect((await logLines(board)).length).toBeLessThan(5));
      const c = peer(board, false);
      await c.client.ready;
      expect(text(c.doc)).toContain("held ");
      expect(text(c.doc)).toHaveLength(260);
    });

    it("sends each held change once", async () => {
      const { board, a, b, hold } = await pair();
      hold.on = true;
      b.client.holdChanged();
      b.doc.getText("t").insert(0, "one ");
      b.doc.getText("t").insert(4, "two ");
      const before = (await logLines(board)).length;
      hold.on = false;
      b.client.holdChanged();
      await vi.waitFor(() => expect(text(a.doc)).toBe("one two start"));
      b.client.holdChanged();
      await pause();
      expect((await logLines(board)).length - before).toBe(1);
      expect(text(a.doc)).toBe("one two start");
    });
  });

  it("knows when the board was last changed: from the welcome, then from every update sent or received", async () => {
    const board = boardId();
    const a = peer(board, true);
    a.doc.getText("t").insert(0, "start");
    await a.client.ready;
    await vi.waitFor(async () => expect(await logLines(board)).toHaveLength(1));
    const old = new Date(Date.now() - 3 * 86_400_000);
    a.client.destroy();
    await relay.restart();
    vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
    await utimes(join(relay.dataDir, `${board}.log`), old, old);
    const b = peer(board, false);
    await b.client.ready;
    expect(Math.abs(b.client.lastChange! - old.getTime())).toBeLessThan(2000);
    const c = peer(board, false);
    await c.client.ready;
    b.doc.getText("t").insert(0, "edit ");
    await vi.waitFor(() => expect(text(c.doc)).toBe("edit start"));
    expect(Date.now() - b.client.lastChange!).toBeLessThan(5000);
    expect(Date.now() - c.client.lastChange!).toBeLessThan(5000);
  });

  it("flushes a pending update to the relay log before reporting success", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    a.doc.getText("t").insert(0, "Persist before handover");
    expect(await a.client.flush()).toBe(true);
    expect(await logLines(board)).not.toHaveLength(0);
    const b = peer(board, false);
    await b.client.ready;
    expect(text(b.doc)).toBe("Persist before handover");
  });

  it("deletes the board from the relay for everyone, so it can be shared again under a new id and password", async () => {
    const board = boardId();
    const a = peer(board, true);
    a.doc.getText("t").insert(0, "kept");
    await a.client.ready;
    const b = peer(board, false);
    await b.client.ready;
    await vi.waitFor(() => expect(text(b.doc)).toBe("kept"));
    expect(await a.client.deleteBoard()).toBe(true);
    await vi.waitFor(() => expect(b.statuses.at(-1)).toBe("missing"));
    expect(a.statuses.at(-1)).toBe("missing");
    await expect(peer(board, false).client.ready).rejects.toBe("missing");

    const next = boardId();
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(a.doc));
    const newKeys = await deriveKeys("another long password", next);
    const shared = new SyncClient(next, copy, new Awareness(copy), newKeys, "", () => undefined);
    clients.push(shared);
    await shared.ready;
    const joinedDoc = new Y.Doc();
    const joined = new SyncClient(next, joinedDoc, new Awareness(joinedDoc), newKeys, undefined, () => undefined);
    clients.push(joined);
    await joined.ready;
    await vi.waitFor(() => expect(text(joinedDoc)).toBe("kept"));
  });

  it("answers false to deleting when it is not connected", async () => {
    const board = boardId();
    const a = peer(board, true);
    await a.client.ready;
    await restartRelay(a);
    expect(await a.client.deleteBoard()).toBe(false);
  });
});
