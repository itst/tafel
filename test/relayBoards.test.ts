import { mkdir, readdir, readFile, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { answerTo, boardId, connect, entry, logins, startRelay, verifierOf, writeBoard, type RawClient, type Relay } from "./relay";

let relay: Relay;

beforeEach(async () => {
  relay = await startRelay();
});

afterEach(async () => {
  await relay.stop();
});

describe("removing inactive boards", () => {
  const DAY_MS = 86_400_000;
  const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
  const filesOf = async (board: string): Promise<string[]> => (await readdir(relay.dataDir)).filter((file) => file.startsWith(board)).sort();
  const age = async (board: string, days: number): Promise<void> => {
    const time = new Date(Date.now() - days * DAY_MS);
    for (const file of await filesOf(board)) await utimes(join(relay.dataDir, file), time, time);
  };
  const daysSinceChange = async (board: string): Promise<number> =>
    Math.round((Date.now() - (await stat(join(relay.dataDir, `${board}.log`))).mtimeMs) / DAY_MS);
  const trashed = async (): Promise<string[]> => (await readdir(join(relay.dataDir, "trash")).catch(() => [])).sort();
  const daysOld = async (file: string): Promise<number> => Math.round((Date.now() - (await stat(file)).mtimeMs) / DAY_MS);
  /** A board in the trash as the relay leaves it there, trashed `days` ago. */
  const putInTrash = async (board: string, days: number): Promise<void> => {
    const trash = join(relay.dataDir, "trash");
    await mkdir(trash, { recursive: true });
    await writeBoard(trash, board, "secret", entry(1));
    const time = new Date(Date.now() - days * DAY_MS);
    await utimes(join(trash, `${board}.json`), time, time);
  };
  const restartWith = async (env: Record<string, string>): Promise<void> => {
    await relay.stop();
    relay = await startRelay({ env });
  };

  it("removes all files of boards unchanged for MAX_AGE_DAYS, and nothing else", async () => {
    await restartWith({ MAX_AGE_DAYS: "3", PRUNE_INTERVAL_MS: "50" });
    const [old, recent, orphan] = [boardId(), boardId(), boardId()];
    await writeBoard(relay.dataDir, old, "secret", entry(1));
    for (const suffix of ["log.tmp", "json.tmp"]) await writeFile(join(relay.dataDir, `${old}.${suffix}`), "");
    await writeBoard(relay.dataDir, recent, "secret", entry(1));
    await writeFile(join(relay.dataDir, `${orphan}.log`), entry(1));
    await writeFile(join(relay.dataDir, "notes.log"), "not a board");
    await utimes(join(relay.dataDir, "notes.log"), new Date(0), new Date(0));
    await age(old, 4);
    await age(orphan, 4);
    await age(recent, 2);
    await relay.restart();
    await wait(200);
    expect((await readdir(relay.dataDir)).sort()).toEqual([`${recent}.json`, `${recent}.log`, "notes.log", "trash"].sort());
    expect(await trashed()).toEqual([`${old}.json`, `${old}.log`, `${orphan}.log`].sort());
  });

  it("moves an inactive board to the trash and answers its link with missing", async () => {
    await restartWith({ MAX_AGE_DAYS: "3", PRUNE_INTERVAL_MS: "50" });
    const board = boardId();
    await writeBoard(relay.dataDir, board, "secret", entry(1));
    await age(board, 4);
    await relay.restart();
    await wait(200);
    expect(await filesOf(board)).toEqual([]);
    expect(await trashed()).toEqual([`${board}.json`, `${board}.log`]);
    expect(await readFile(join(relay.dataDir, "trash", `${board}.log`), "utf8")).toBe(entry(1));
    expect(await daysOld(join(relay.dataDir, "trash", `${board}.json`))).toBe(0);
    expect(await daysOld(join(relay.dataDir, "trash", `${board}.log`))).toBe(4);
    expect(await answerTo(relay.port, { board, verifier: verifierOf("secret") })).toBe("missing");
  });

  it("purges a trashed board after TRASH_DAYS", async () => {
    await restartWith({ TRASH_DAYS: "2", PRUNE_INTERVAL_MS: "50" });
    const [gone, kept] = [boardId(), boardId()];
    await putInTrash(gone, 3);
    await putInTrash(kept, 1);
    await writeFile(join(relay.dataDir, "trash", "notes.txt"), "not a board");
    await utimes(join(relay.dataDir, "trash", "notes.txt"), new Date(0), new Date(0));
    await relay.restart();
    await wait(200);
    expect(await trashed()).toEqual([`${kept}.json`, `${kept}.log`, "notes.txt"].sort());
  });

  it("deletes at once with TRASH_DAYS=0", async () => {
    await restartWith({ MAX_AGE_DAYS: "3", TRASH_DAYS: "0", PRUNE_INTERVAL_MS: "50" });
    const board = boardId();
    await writeBoard(relay.dataDir, board, "secret", entry(1));
    await age(board, 4);
    await relay.restart();
    await wait(200);
    expect(await filesOf(board)).toEqual([]);
    expect(await trashed()).toEqual([]);
  });

  it("creates no board for an id that is in the trash, so only a restore brings it back", async () => {
    const board = boardId();
    await putInTrash(board, 1);
    const hello = { board, verifier: verifierOf("another secret") };
    expect(await answerTo(relay.port, hello)).toBe("missing");
    expect(await answerTo(relay.port, { ...hello, create: true })).toBe("missing");
    expect(await trashed()).toEqual([`${board}.json`, `${board}.log`]);
    expect(await filesOf(board)).toEqual([]);
  });

  it("refuses to start when TRASH_DAYS is not a whole number", async () => {
    await expect(startRelay({ env: { TRASH_DAYS: "1.5" } })).rejects.toThrow("TRASH_DAYS");
    await expect(startRelay({ env: { TRASH_DAYS: "-1" } })).rejects.toThrow("TRASH_DAYS");
  });

  it("tells a client when the board was last changed, and after an edit that it was just now", async () => {
    const { right } = await logins(relay);
    const board = String(right.board);
    await age(board, 3);
    await relay.restart();
    const client = await connect(relay.port, right);
    const welcome = await client.next();
    expect(Math.round((Date.now() - Number(welcome.lastChange)) / DAY_MS)).toBe(3);
    client.send({ t: "update", data: "edit" });
    await client.next();
    const second = await connect(relay.port, right);
    expect(Date.now() - Number((await second.next()).lastChange)).toBeLessThan(5000);
    client.socket.close();
    second.socket.close();
  });

  it("gives open boards time to reconnect after a restart before removing any", async () => {
    const { right } = await logins(relay);
    await age(String(right.board), 30);
    await relay.restart();
    await wait(200);
    expect(await answerTo(relay.port, right)).toBe("welcome");
  });

  it("keeps a board when it cannot tell how old its log is", async () => {
    await restartWith({ PRUNE_INTERVAL_MS: "50" });
    const board = boardId();
    await writeBoard(relay.dataDir, board, "secret", "");
    await age(board, 30);
    const log = join(relay.dataDir, `${board}.log`);
    await rm(log);
    await symlink(log, log);
    await relay.restart();
    await wait(200);
    expect(await filesOf(board)).toEqual([`${board}.json`, `${board}.log`]);
  });

  it("keeps a board while someone has it open, with everything they write", async () => {
    await restartWith({ PRUNE_INTERVAL_MS: "50" });
    const board = boardId();
    await writeBoard(relay.dataDir, board, "secret", entry(1));
    const client = await connect(relay.port, { board, verifier: verifierOf("secret") });
    expect((await client.next()).t).toBe("welcome");
    await age(board, 30);
    await wait(200);
    client.send({ t: "update", data: "data-2" });
    expect((await client.next()).t).toBe("ack");
    await wait(100);
    expect(await readFile(join(relay.dataDir, `${board}.log`), "utf8")).toBe(entry(1) + entry(2));
    await age(board, 30);
    client.socket.close();
    await wait(300);
    expect(await filesOf(board)).toEqual([]);
    expect(await answerTo(relay.port, { board, verifier: verifierOf("secret") })).toBe("missing");
  });

  it("does not count opening or compacting a board as a change, but an edit", async () => {
    const { right } = await logins(relay);
    const board = String(right.board);
    await writeFile(join(relay.dataDir, `${board}.log`), entry(1) + entry(2));
    await age(board, 5);
    const client = await connect(relay.port, right);
    await client.next();
    client.send({ t: "compact", upTo: 2, data: "snapshot" });
    await wait(200);
    expect(await readFile(join(relay.dataDir, `${board}.log`), "utf8")).toBe(`${JSON.stringify({ seq: 2, data: "snapshot" })}\n`);
    expect(await daysSinceChange(board)).toBe(5);
    client.send({ t: "update", data: "edit" });
    await client.next();
    await wait(100);
    expect(await daysSinceChange(board)).toBe(0);
    client.send({ t: "compact", upTo: 3, data: "snapshot" });
    await wait(100);
    expect(await daysSinceChange(board)).toBe(0);
    client.socket.close();
  });

  it("does not count repairing a log as a change", async () => {
    const { right } = await logins(relay);
    const board = String(right.board);
    for (const log of [`${entry(1)}{"seq":2,"da`, entry(1).trimEnd()]) {
      await writeFile(join(relay.dataDir, `${board}.log`), log);
      await age(board, 5);
      expect(await answerTo(relay.port, right)).toBe("welcome");
      await wait(150);
      expect(await readFile(join(relay.dataDir, `${board}.log`), "utf8")).toBe(entry(1));
      expect(await daysSinceChange(board)).toBe(5);
    }
  });
});

describe("the operator's admin endpoint", () => {
  const TOKEN = "an-admin-token-of-enough-length";
  let admin: Relay;

  beforeEach(async () => {
    admin = await startRelay({ env: { ADMIN_TOKEN: TOKEN } });
  });
  afterEach(async () => {
    await admin.stop();
  });

  const call = (target: Relay, method: string, path: string, token: string | null = TOKEN, prefix = ""): Promise<Response> =>
    fetch(`http://127.0.0.1:${target.port}${prefix}/admin/${path}`, { method, headers: token === null ? {} : { authorization: `Bearer ${token}` } });
  type Listed = { id: string; bytes: number; lastChange: number; connected: number; trashed: boolean };
  const list = async (): Promise<Listed[]> => ((await (await call(admin, "GET", "boards")).json()) as { boards: Listed[] }).boards;
  const liveFiles = async (board: string): Promise<string[]> => (await readdir(admin.dataDir)).filter((file) => file.startsWith(board)).sort();
  const trashFiles = async (): Promise<string[]> => (await readdir(join(admin.dataDir, "trash")).catch(() => [])).sort();
  const hello = (board: string): Record<string, unknown> => ({ board, verifier: verifierOf("secret") });

  it("answers 404 without ADMIN_TOKEN", async () => {
    expect((await call(relay, "GET", "boards")).status).toBe(404);
    expect((await call(relay, "DELETE", `boards/${boardId()}`)).status).toBe(404);
    expect((await call(relay, "POST", `boards/${boardId()}/restore`)).status).toBe(404);
  });

  it("refuses to start with an admin token shorter than 20 characters", async () => {
    await expect(startRelay({ env: { ADMIN_TOKEN: "short" } })).rejects.toThrow("ADMIN_TOKEN must be at least 20 characters");
  });

  it("answers 401 without the token and limits repeated wrong tokens", async () => {
    expect((await call(admin, "GET", "boards", null)).status).toBe(401);
    for (let i = 0; i < 9; i++) expect((await call(admin, "GET", "boards", `${TOKEN}x`)).status).toBe(401);
    expect((await call(admin, "GET", "boards")).status).toBe(429);
    expect((await call(admin, "DELETE", `boards/${boardId()}`)).status).toBe(429);
  });

  it("counts wrong admin tokens and wrong board passwords apart, so neither locks the other out", async () => {
    const { right } = await logins(admin);
    for (let i = 0; i < 10; i++) expect((await call(admin, "GET", "boards", `${TOKEN}x`)).status).toBe(401);
    expect((await call(admin, "GET", "boards")).status).toBe(429);
    expect(await answerTo(admin.port, right)).toBe("welcome");
    const other = await startRelay({ env: { ADMIN_TOKEN: TOKEN } });
    try {
      const board = await logins(other);
      for (let i = 0; i < 10; i++) expect(await answerTo(other.port, board.wrong)).toBe("denied");
      expect(await answerTo(other.port, board.right)).toBe("limited");
      expect((await call(other, "GET", "boards")).status).toBe(200);
    } finally {
      await other.stop();
    }
  });

  it("lists a board with its size, last change and number of connected clients, never cached, also below a prefix", async () => {
    const board = boardId();
    await writeBoard(admin.dataDir, board, "secret", entry(1));
    const before = await list();
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ id: board, connected: 0, trashed: false });
    expect(before[0].bytes).toBeGreaterThan(entry(1).length);
    expect(Date.now() - before[0].lastChange).toBeLessThan(10_000);
    const client = await connect(admin.port, hello(board));
    await client.next();
    expect((await list())[0].connected).toBe(1);
    client.socket.close();
    const response = await call(admin, "GET", "boards", TOKEN, "/tafel");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("deletes a board in use: its clients get missing and the board is in the trash", async () => {
    const board = boardId();
    await writeBoard(admin.dataDir, board, "secret", entry(1));
    const client = await connect(admin.port, hello(board));
    await client.next();
    client.send({ t: "update", data: "data-2" });
    await client.next();
    expect((await call(admin, "DELETE", `boards/${board}`)).status).toBe(204);
    expect(await client.next()).toEqual({ t: "missing" });
    await client.closed;
    expect(await liveFiles(board)).toEqual([]);
    expect(await trashFiles()).toEqual([`${board}.json`, `${board}.log`]);
    expect(await readFile(join(admin.dataDir, "trash", `${board}.log`), "utf8")).toBe(entry(1) + entry(2));
    expect(await answerTo(admin.port, hello(board))).toBe("missing");
    expect(await list()).toMatchObject([{ id: board, trashed: true, connected: 0 }]);
  });

  it("deletes a trashed board for good, and answers 404 for a board it does not have", async () => {
    const board = boardId();
    await writeBoard(admin.dataDir, board, "secret", entry(1));
    expect((await call(admin, "DELETE", `boards/${board}`)).status).toBe(204);
    expect((await call(admin, "DELETE", `boards/${board}`)).status).toBe(204);
    expect(await trashFiles()).toEqual([]);
    expect((await call(admin, "DELETE", `boards/${board}`)).status).toBe(404);
    expect((await call(admin, "DELETE", "boards/not-a-board-id")).status).toBe(404);
    expect((await call(admin, "DELETE", "boards/..%2F..%2Fetc")).status).toBe(404);
  });

  it("restores a trashed board with its content, and gives it a full retention period", async () => {
    const board = boardId();
    await writeBoard(admin.dataDir, board, "secret", entry(1));
    const old = new Date(Date.now() - 5 * 86_400_000);
    await utimes(join(admin.dataDir, `${board}.log`), old, old);
    expect((await call(admin, "DELETE", `boards/${board}`)).status).toBe(204);
    expect((await call(admin, "POST", `boards/${board}/restore`)).status).toBe(204);
    expect(await trashFiles()).toEqual([]);
    const client = await connect(admin.port, hello(board));
    const welcome = await client.next();
    expect(welcome).toMatchObject({ t: "welcome", entries: [{ seq: 1, data: "data-1" }] });
    expect(Date.now() - Number(welcome.lastChange)).toBeLessThan(10_000);
    client.socket.close();
    expect((await call(admin, "POST", `boards/${board}/restore`)).status).toBe(404);
  });

  it("does not restore over a board of the same id that exists again", async () => {
    const board = boardId();
    await writeBoard(admin.dataDir, board, "secret", entry(1));
    await mkdir(join(admin.dataDir, "trash"), { recursive: true });
    await writeBoard(join(admin.dataDir, "trash"), board, "other", entry(1) + entry(2));
    expect((await call(admin, "POST", `boards/${board}/restore`)).status).toBe(404);
    expect(await readFile(join(admin.dataDir, `${board}.log`), "utf8")).toBe(entry(1));
  });

  it("a client reconnecting during a deletion gets missing", async () => {
    const board = boardId();
    await writeBoard(admin.dataDir, board, "secret", entry(1));
    const first = await connect(admin.port, hello(board));
    await first.next();
    const deletion = call(admin, "DELETE", `boards/${board}`);
    const answers = await Promise.all(Array.from({ length: 5 }, () => answerTo(admin.port, hello(board))));
    expect((await deletion).status).toBe(204);
    expect(answers.filter((answer) => answer !== "missing" && answer !== "welcome")).toEqual([]);
    expect(await answerTo(admin.port, hello(board))).toBe("missing");
    expect(await liveFiles(board)).toEqual([]);
    expect(await trashFiles()).toEqual([`${board}.json`, `${board}.log`]);
    first.socket.close();
  });
});

describe("deleting a board on a participant's request", () => {
  it("deletes a board for good when a participant asks, and tells the others it is missing", async () => {
    const board = boardId();
    await writeBoard(relay.dataDir, board, "secret", entry(1));
    const hello = { board, verifier: verifierOf("secret") };
    const [asking, other] = [await connect(relay.port, hello), await connect(relay.port, hello)];
    await asking.next();
    await other.next();
    asking.send({ t: "delete" });
    const nextOf = async (client: RawClient, type: string): Promise<Record<string, unknown>> => {
      for (;;) {
        const message = await client.next();
        if (message.t === type) return message;
      }
    };
    expect(await nextOf(asking, "deleted")).toEqual({ t: "deleted" });
    expect((await readdir(relay.dataDir)).filter((file) => file.startsWith(board))).toEqual([]);
    expect(await nextOf(asking, "missing")).toEqual({ t: "missing" });
    expect(await nextOf(other, "missing")).toEqual({ t: "missing" });
    await Promise.all([asking.closed, other.closed]);
    expect(await answerTo(relay.port, hello)).toBe("missing");
    await expect.poll(async () => (await readdir(relay.dataDir)).filter((file) => file.startsWith(board))).toEqual([]);
    expect(await readdir(join(relay.dataDir, "trash")).catch(() => [])).toEqual([]);
    expect(await answerTo(relay.port, hello)).toBe("missing");
    await expect.poll(() => relay.output()).toContain(`Deleted board ${board} on a participant's request`);
  });

  it("ignores a delete from a connection that has not logged in", async () => {
    const board = boardId();
    await writeBoard(relay.dataDir, board, "secret", entry(1));
    const intruder = await connect(relay.port, { board, verifier: verifierOf("wrong") });
    expect((await intruder.next()).t).toBe("denied");
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/sync`);
    await new Promise((open) => socket.once("open", open));
    socket.send(JSON.stringify({ t: "delete", board }));
    await new Promise((done) => setTimeout(done, 200));
    socket.close();
    expect(await answerTo(relay.port, { board, verifier: verifierOf("secret") })).toBe("welcome");
  });

  it("answers every one of several participants asking at once, and lets nobody back in meanwhile", async () => {
    const board = boardId();
    await writeBoard(relay.dataDir, board, "secret", entry(1));
    const hello = { board, verifier: verifierOf("secret") };
    const asking = await Promise.all([connect(relay.port, hello), connect(relay.port, hello), connect(relay.port, hello)]);
    for (const client of asking) await client.next();
    for (const client of asking) client.send({ t: "delete" });
    const answers = await Promise.all(Array.from({ length: 6 }, () => answerTo(relay.port, hello)));
    await Promise.all(asking.map((client) => client.closed));
    expect(answers).toEqual(Array(6).fill("missing"));
    await expect.poll(async () => (await readdir(relay.dataDir)).filter((file) => file.startsWith(board))).toEqual([]);
  });
});
