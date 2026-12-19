import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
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

describe("loading a board's log", () => {
  it("skips a half-written last line and serves the complete entries", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", `${entry(1)}${entry(2)}{"seq":3,"da`);
    const client = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    const welcome = await client.next();
    expect(welcome.t).toBe("welcome");
    expect(welcome.entries).toEqual([
      { seq: 1, data: "data-1" },
      { seq: 2, data: "data-2" },
    ]);
    client.socket.close();
  });

  it("keeps entries appended after a half-written line readable", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", `${entry(1)}{"seq":2,"da`);
    const writer = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    await writer.next();
    writer.send({ t: "update", data: "fresh" });
    expect(await writer.next()).toEqual({ t: "ack", seq: 2 });
    writer.socket.close();
    await writer.closed;
    await expect.poll(() => readFile(join(relay.dataDir, `${id}.log`), "utf8")).toContain("fresh");

    await relay.restart();
    const reader = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    const welcome = await reader.next();
    expect(welcome.entries).toEqual([
      { seq: 1, data: "data-1" },
      { seq: 2, data: "fresh" },
    ]);
    reader.socket.close();
  });

  it("ignores lines that are valid JSON but not entries", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", `${entry(1)}null\n{"seq":"x","data":1}\n${entry(2)}`);
    const client = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    const welcome = await client.next();
    expect(welcome.entries).toEqual([
      { seq: 1, data: "data-1" },
      { seq: 2, data: "data-2" },
    ]);
    client.socket.close();
  });

  it("retries loading a board after a failed load instead of failing forever", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const log = join(relay.dataDir, `${id}.log`);
    await rm(log);
    await mkdir(log);
    const first = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    await first.closed;

    await rm(log, { recursive: true });
    await writeBoard(relay.dataDir, id, "secret", entry(1));
    const second = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    const welcome = await second.next();
    expect(welcome).toMatchObject({ t: "welcome", entries: [{ seq: 1, data: "data-1" }] });
    second.socket.close();
  });

  it("rewrites the log without the broken lines", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", `${entry(1)}garbage\n${entry(2)}{"seq":3`);
    const client = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    await client.next();
    client.socket.close();
    await client.closed;
    await expect.poll(() => readFile(join(relay.dataDir, `${id}.log`), "utf8")).toBe(`${entry(1)}${entry(2)}`);
  });
});

describe("relaying and storing updates", () => {
  const joinBoard = (id: string) => connect(relay.port, { board: id, verifier: verifierOf("secret") });
  const readLog = (id: string): Promise<string> => readFile(logFile(id), "utf8");
  const logFile = (id: string): string => join(relay.dataDir, `${id}.log`);

  it("sends other clients' updates as text frames", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const writer = await joinBoard(id);
    const reader = await joinBoard(id);
    await writer.next();
    await reader.next();
    const frame = new Promise<{ text: string; isBinary: boolean }>((received) =>
      reader.socket.once("message", (data, isBinary) => received({ text: data.toString(), isBinary })),
    );
    writer.send({ t: "update", data: "hello" });
    expect(await frame).toEqual({ text: JSON.stringify({ t: "update", seq: 1, data: "hello" }), isBinary: false });
    writer.socket.close();
    reader.socket.close();
  });

  it("writes every update of a burst to the log in order, also after the board was closed", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const first = await joinBoard(id);
    await first.next();
    for (let seq = 1; seq <= 200; seq++) first.send({ t: "update", data: `data-${seq}` });
    for (let seq = 1; seq <= 200; seq++) expect(await first.next()).toEqual({ t: "ack", seq });
    first.socket.close();
    await first.closed;
    const burst = Array.from({ length: 200 }, (_, index) => entry(index + 1)).join("");
    await expect.poll(() => readLog(id)).toBe(burst);

    const second = await joinBoard(id);
    await second.next();
    second.send({ t: "update", data: "data-201" });
    expect(await second.next()).toEqual({ t: "ack", seq: 201 });
    second.socket.close();
    await expect.poll(() => readLog(id)).toBe(`${burst}${entry(201)}`);
  });

  it("keeps updates that arrive while a compaction is written", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const client = await joinBoard(id);
    await client.next();
    for (let seq = 1; seq <= 3; seq++) client.send({ t: "update", data: `data-${seq}` });
    client.send({ t: "compact", upTo: 2, data: "snapshot" });
    for (let seq = 4; seq <= 5; seq++) client.send({ t: "update", data: `data-${seq}` });
    for (let seq = 1; seq <= 5; seq++) expect(await client.next()).toEqual({ t: "ack", seq });
    client.socket.close();
    await client.closed;
    const expected = `${JSON.stringify({ seq: 2, data: "snapshot" })}\n${entry(3)}${entry(4)}${entry(5)}`;
    await expect.poll(() => readLog(id)).toBe(expected);

    await relay.restart();
    const reader = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    expect((await reader.next()).entries).toEqual([
      { seq: 2, data: "snapshot" },
      { seq: 3, data: "data-3" },
      { seq: 4, data: "data-4" },
      { seq: 5, data: "data-5" },
    ]);
    reader.socket.close();
  });
});

describe("keeping one room per board", () => {
  const open = async (): Promise<WebSocket> => {
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/sync`);
    await new Promise((done) => socket.once("open", done));
    return socket;
  };
  const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

  it("keeps everyone together when a wrong password arrives while the board loads", async () => {
    const { right, wrong } = await logins(relay);
    const [stranger, member] = await Promise.all([open(), open()]);
    const received: unknown[] = [];
    const welcomed = new Promise<void>((done) =>
      member.on("message", (raw) => {
        const { t } = JSON.parse(raw.toString()) as { t: string };
        received.push(t);
        if (t === "welcome") done();
      }),
    );
    stranger.send(JSON.stringify({ t: "hello", client: 9, create: false, ...wrong }));
    member.send(JSON.stringify({ t: "hello", client: 1, create: false, ...right }));
    await welcomed;
    const later = await connect(relay.port, { ...right, client: 2 });
    expect((await later.next()).t).toBe("welcome");
    later.send({ t: "update", data: "data" });
    expect((await later.next()).t).toBe("ack");
    await wait(100);
    expect(received).toContain("update");
    member.close();
    later.socket.close();
  });

  it("frees a board whose only visitor left before the login finished", async () => {
    const { right } = await logins(relay);
    const board = String(right.board);
    await writeFile(join(relay.dataDir, `${board}.log`), `${JSON.stringify({ seq: 1, data: "A".repeat(30_000_000) })}\n`);
    const visitor = await open();
    visitor.send(JSON.stringify({ t: "hello", client: 1, create: false, ...right }));
    await wait(5);
    visitor.terminate();
    await wait(1000);
    for (const suffix of ["json", "log"]) await rm(join(relay.dataDir, `${board}.${suffix}`));
    expect(await answerTo(relay.port, right)).toBe("missing");
  });
});

describe("running out of room", () => {
  const login = (id: string): Record<string, unknown> => ({ board: id, verifier: verifierOf("secret") });
  const readLog = (target: Relay, id: string): Promise<string> => readFile(join(target.dataDir, `${id}.log`), "utf8");
  const withEnv = async (env: Record<string, string>, run: (target: Relay) => Promise<void>): Promise<void> => {
    const target = await startRelay({ env });
    try {
      await run(target);
    } finally {
      await target.stop();
    }
  };

  it("with too little free disk space stores no update and creates no board, but lets people in and takes a compaction", async () => {
    await withEnv({ MIN_FREE_BYTES: String(2 ** 50), FULL_GRACE_MS: "200" }, async (target) => {
      expect(target.output()).toContain("MIN_FREE_BYTES");
      const id = boardId();
      await writeBoard(target.dataDir, id, "secret", entry(1) + entry(2));
      expect(await answerTo(target.port, { ...login(boardId()), create: true })).toBe("full");
      const client = await connect(target.port, login(id));
      expect((await client.next()).t).toBe("welcome");
      client.send({ t: "update", data: "data-3" });
      expect(await client.next()).toEqual({ t: "full" });
      client.send({ t: "compact", upTo: 2, data: "snapshot" });
      await expect.poll(() => readLog(target, id)).toBe(`${JSON.stringify({ seq: 2, data: "snapshot" })}\n`);
      await client.closed;
    });
  });

  it("refuses updates to a board whose log outgrew the limit until someone compacts it", async () => {
    await withEnv({ MAX_ROOM_BYTES: "20", FULL_GRACE_MS: "200" }, async (target) => {
      const id = boardId();
      await writeBoard(target.dataDir, id, "secret", "");
      const writer = await connect(target.port, login(id));
      await writer.next();
      writer.send({ t: "update", data: "0123456789" });
      writer.send({ t: "update", data: "0123456789" });
      expect(await writer.next()).toEqual({ t: "ack", seq: 1 });
      expect(await writer.next()).toEqual({ t: "ack", seq: 2 });
      writer.send({ t: "update", data: "x" });
      expect(await writer.next()).toEqual({ t: "full" });
      writer.send({ t: "update", data: "y" });
      writer.send({ t: "compact", upTo: 2, data: "small" });
      await expect.poll(() => readLog(target, id)).toBe(`${JSON.stringify({ seq: 2, data: "small" })}\n`);
      await writer.closed;
      const next = await connect(target.port, login(id));
      await next.next();
      next.send({ t: "update", data: "z" });
      expect(await next.next()).toEqual({ t: "ack", seq: 3 });
      next.socket.close();
    });
  });

  it("counts what a board's log already holds when it is loaded", async () => {
    await withEnv({ MAX_ROOM_BYTES: "10" }, async (target) => {
      const id = boardId();
      await writeBoard(target.dataDir, id, "secret", entry(1) + entry(2));
      const client = await connect(target.port, login(id));
      await client.next();
      client.send({ t: "update", data: "x" });
      expect(await client.next()).toEqual({ t: "full" });
      client.socket.close();
    });
  });

  it("lets one address create only so many boards per hour on an open relay, and any number with a create token", async () => {
    await withEnv({ MAX_NEW_BOARDS_PER_HOUR: "2" }, async (target) => {
      const create = (): Record<string, unknown> => ({ ...login(boardId()), create: true });
      expect(await answerTo(target.port, create())).toBe("welcome");
      expect(await answerTo(target.port, create())).toBe("welcome");
      const third = create();
      expect(await answerTo(target.port, third)).toBe("full");
      expect(await answerTo(target.port, login(String(third.board)))).toBe("missing");
    });
    await withEnv({ MAX_NEW_BOARDS_PER_HOUR: "2", CREATE_TOKEN: "token" }, async (target) => {
      for (let i = 0; i < 3; i++) expect(await answerTo(target.port, { ...login(boardId()), create: true, token: "token" })).toBe("welcome");
    });
  });

  it("refuses to start with limits that are not whole numbers", { timeout: 20_000 }, async () => {
    await expect(startRelay({ env: { MIN_FREE_BYTES: "-1" } })).rejects.toThrow("MIN_FREE_BYTES");
    await expect(startRelay({ env: { MAX_NEW_BOARDS_PER_HOUR: "many" } })).rejects.toThrow("MAX_NEW_BOARDS_PER_HOUR");
  });

  it("refuses to start with an empty CREATE_TOKEN, which would let anyone create boards", async () => {
    await expect(startRelay({ env: { CREATE_TOKEN: "" } })).rejects.toThrow("CREATE_TOKEN");
  });
});

describe("a log that cannot be written", () => {
  it("sends everyone on the board away, so they come back to what is on disk and send again what it lacks", async () => {
    const id = boardId();
    const log = join(relay.dataDir, `${id}.log`);
    await writeBoard(relay.dataDir, id, "secret", entry(1));
    const hello = { board: id, verifier: verifierOf("secret") };
    const writer = await connect(relay.port, hello);
    const reader = await connect(relay.port, hello);
    await writer.next();
    await reader.next();
    await rm(log);
    await mkdir(log);
    writer.send({ t: "update", data: "lost" });
    await Promise.all([writer.closed, reader.closed]);
    expect(relay.output()).toContain(`Writing room ${id} failed`);
    await rm(log, { recursive: true });
    await writeFile(log, entry(1));
    const back = await connect(relay.port, hello);
    expect(await back.next()).toMatchObject({ t: "welcome", entries: [{ seq: 1, data: "data-1" }] });
    back.socket.close();
  });
});

describe("what the boards one address has open may hold together", () => {
  let small: Relay;
  beforeEach(async () => {
    small = await startRelay({ env: { MAX_ADDRESS_BYTES: "300", TRUST_PROXY: "1" } });
  });
  afterEach(async () => {
    await small.stop();
  });

  const from = (address: string): WebSocket.ClientOptions => ({ headers: { "x-forwarded-for": address } });
  const open = async (id: string, address = "198.51.100.7"): Promise<RawClient> => {
    const client = await connect(small.port, { board: id, verifier: verifierOf("secret") }, from(address));
    expect((await client.next()).t).toBe("welcome");
    return client;
  };
  const boards = async (...logs: string[]): Promise<string[]> =>
    Promise.all(
      logs.map(async (log) => {
        const id = boardId();
        await writeBoard(small.dataDir, id, "secret", log);
        return id;
      }),
    );
  const data = "x".repeat(200);

  it("refuses an update that takes them past the limit, but not one from another address", async () => {
    const [one, two] = await boards("", "");
    const first = await open(one);
    const second = await open(two);
    first.send({ t: "update", data });
    expect(await first.next()).toEqual({ t: "ack", seq: 1 });
    second.send({ t: "update", data });
    expect(await second.next()).toEqual({ t: "full" });
    const other = await open(two, "203.0.113.9");
    other.send({ t: "update", data });
    expect(await other.next()).toEqual({ t: "ack", seq: 1 });
    for (const client of [first, second, other]) client.socket.close();
  });

  it("lets nobody open a board that would take them past it, until they closed another", async () => {
    const log = `${JSON.stringify({ seq: 1, data })}\n`;
    const [one, two] = await boards(log, log);
    const first = await open(one);
    expect(await answerTo(small.port, { board: two, verifier: verifierOf("secret") }, from("198.51.100.7"))).toBe("full");
    first.socket.close();
    await first.closed;
    await expect.poll(() => answerTo(small.port, { board: two, verifier: verifierOf("secret") }, from("198.51.100.7"))).toBe("welcome");
  });

  it("counts a board once, however many of the address have it open", async () => {
    const [one] = await boards(entry(1).repeat(8));
    const clients = [await open(one), await open(one), await open(one)];
    for (const client of clients) client.socket.close();
  });
});
