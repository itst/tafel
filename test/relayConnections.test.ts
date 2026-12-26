import { createConnection } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { MAX_PRESENCE_BYTES } from "../shared/protocol";
import { boardId, connect, entry, slowProxy, startRelay, verifierOf, writeBoard, type RawClient, type Relay } from "./relay";

let relay: Relay;

beforeEach(async () => {
  relay = await startRelay();
});

afterEach(async () => {
  await relay.stop();
});

describe("heartbeat", () => {
  let fastHeartbeat: Relay;

  beforeEach(async () => {
    fastHeartbeat = await startRelay({ env: { HEARTBEAT_MS: "250" } });
  });

  afterEach(async () => {
    await fastHeartbeat.stop();
  });

  const writeLargeBoard = async (): Promise<string> => {
    const id = boardId();
    const data = "x".repeat(16 * 1024 * 1024);
    await writeBoard(fastHeartbeat.dataDir, id, "secret", `${JSON.stringify({ seq: 1, data })}\n`);
    return id;
  };

  it("keeps a slow connection that is still receiving a large welcome", { timeout: 20_000 }, async () => {
    const id = await writeLargeBoard();
    const proxy = await slowProxy(fastHeartbeat.port, 4 * 1024 * 1024);
    try {
      const client = await connect(proxy.port, { board: id, verifier: verifierOf("secret") });
      const welcome = await client.next();
      expect(welcome).toMatchObject({ t: "welcome", entries: [{ seq: 1 }] });
      client.socket.close();
    } finally {
      await proxy.stop();
    }
  });

  it("drops a connection that stopped receiving", async () => {
    const id = boardId();
    await writeBoard(fastHeartbeat.dataDir, id, "secret", entry(1));
    const observer = await connect(fastHeartbeat.port, { board: id, verifier: verifierOf("secret") });
    await observer.next();
    const proxy = await slowProxy(fastHeartbeat.port, 64 * 1024 * 1024);
    try {
      const stalled = await connect(proxy.port, { board: id, verifier: verifierOf("secret"), client: 2 });
      expect(await stalled.next()).toMatchObject({ t: "welcome" });
      proxy.stall();
      expect(await observer.next()).toEqual({ t: "leave", client: 2 });
    } finally {
      observer.socket.close();
      await proxy.stop();
    }
  });
});

describe("backlog limit", () => {
  let smallBacklog: Relay;

  beforeEach(async () => {
    smallBacklog = await startRelay({ env: { MAX_BACKLOG_BYTES: String(1024 * 1024) } });
  });

  afterEach(async () => {
    await smallBacklog.stop();
  });

  const joinDirectly = async (id: string): Promise<RawClient> => {
    const client = await connect(smallBacklog.port, { board: id, verifier: verifierOf("secret") });
    expect(await client.next()).toMatchObject({ t: "welcome" });
    return client;
  };

  it("keeps a client whose backlog is mostly a large welcome still on its way", { timeout: 20_000 }, async () => {
    const id = boardId();
    const data = "x".repeat(4 * 1024 * 1024);
    await writeBoard(smallBacklog.dataDir, id, "secret", `${JSON.stringify({ seq: 1, data })}\n`);
    const observer = await joinDirectly(id);
    const proxy = await slowProxy(smallBacklog.port, 2 * 1024 * 1024);
    try {
      const slow = await connect(proxy.port, { board: id, verifier: verifierOf("secret"), client: 2 });
      const welcome = slow.next();
      await new Promise((wait) => setTimeout(wait, 300));
      observer.send({ t: "update", data: "y".repeat(100 * 1024) });
      expect(await welcome).toMatchObject({ t: "welcome", entries: [{ seq: 1 }] });
      expect(await slow.next()).toMatchObject({ t: "update", seq: 2 });
      slow.socket.close();
    } finally {
      observer.socket.close();
      await proxy.stop();
    }
  });

  it("drops a client whose backlog outgrows the limit", { timeout: 10_000 }, async () => {
    const id = boardId();
    await writeBoard(smallBacklog.dataDir, id, "secret", entry(1));
    const observer = await joinDirectly(id);
    const proxy = await slowProxy(smallBacklog.port, 64 * 1024 * 1024);
    try {
      const stalled = await connect(proxy.port, { board: id, verifier: verifierOf("secret"), client: 2 });
      expect(await stalled.next()).toMatchObject({ t: "welcome" });
      proxy.stall();
      const update = "y".repeat(512 * 1024);
      for (let sent = 0; sent < 20; sent++) observer.send({ t: "update", data: update });
      let message = await observer.next();
      while (message.t === "ack") message = await observer.next();
      expect(message).toEqual({ t: "leave", client: 2 });
    } finally {
      observer.socket.close();
      await proxy.stop();
    }
  });
});

describe("before login", () => {
  const closesWithin = (closed: Promise<void>, ms: number): Promise<boolean> =>
    Promise.race([closed.then(() => true), new Promise<boolean>((done) => setTimeout(() => done(false), ms))]);

  it("drops a connection that sends more than a hello's worth of data before logging in", async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/sync`);
    const closed = new Promise<void>((done) => socket.on("close", () => done()));
    socket.on("error", () => {});
    await new Promise((open) => socket.once("open", open));
    const chunk = Buffer.alloc(64 * 1024, "x");
    for (let i = 0; i < 4; i++) socket.send(chunk, { fin: false });
    expect(await closesWithin(closed, 2000)).toBe(true);
  });

  it("drops a hello longer than any real login", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const client = await connect(relay.port, { board: id, verifier: verifierOf("secret"), padding: "x".repeat(2000) });
    await expect(client.next()).rejects.toThrow("socket closed");
  });

  it("lets a hello with the longest allowed create token through", async () => {
    const token = "€".repeat(256);
    const withToken = await startRelay({ env: { CREATE_TOKEN: token } });
    try {
      const client = await connect(withToken.port, { board: boardId(), verifier: verifierOf("secret"), create: true, token });
      expect((await client.next()).t).toBe("welcome");
      client.socket.close();
    } finally {
      await withToken.stop();
    }
  });

  it("refuses to start with a create token too long to fit a hello", async () => {
    await expect(startRelay({ env: { CREATE_TOKEN: "x".repeat(257) } })).rejects.toThrow("CREATE_TOKEN");
  });

  it("accepts large updates once logged in", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const client = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    expect((await client.next()).t).toBe("welcome");
    client.send({ t: "update", data: "x".repeat(1024 * 1024) });
    expect(await client.next()).toEqual({ t: "ack", seq: 1 });
    client.socket.close();
  });
});

describe("malformed input from anyone", () => {
  const upgrade = (path: string): string =>
    `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`;

  /** Sends `request`, then `after` once the relay has answered, and waits until the relay closes the connection. */
  const exchange = (request: string, after?: Buffer): Promise<void> =>
    new Promise((closed, failed) => {
      const socket = createConnection(relay.port, "127.0.0.1", () => socket.write(request));
      socket.once("data", () => after && socket.write(after));
      socket.on("close", () => closed());
      socket.on("error", failed);
    });

  const answers = async (): Promise<number> => (await fetch(`http://127.0.0.1:${relay.port}/config`)).status;

  it("closes a connection that sends an invalid frame and keeps running", async () => {
    await exchange(upgrade("/sync"), Buffer.from([0xf1, 0x80, 0, 0, 0, 0]));
    expect(await answers()).toBe(200);
  });

  it("refuses an upgrade request whose path is no address and keeps running", async () => {
    await exchange(upgrade("//"));
    expect(await answers()).toBe(200);
  });
});

describe("what a participant may send", () => {
  const joinBoard = (id: string) => connect(relay.port, { board: id, verifier: verifierOf("secret") });

  it("closes a connection that sends presence larger than any real one, and passes none of it on", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const sender = await joinBoard(id);
    const reader = await joinBoard(id);
    await sender.next();
    await reader.next();
    sender.send({ t: "awareness", data: "small" });
    expect(await reader.next()).toEqual({ t: "awareness", data: "small" });
    sender.send({ t: "awareness", data: "x".repeat(MAX_PRESENCE_BYTES + 1) });
    await sender.closed;
    expect(await reader.next()).toEqual({ t: "leave", client: 1 });
    const late = await joinBoard(id);
    expect((await late.next()).awareness).toEqual([]);
    reader.socket.close();
    late.socket.close();
  });

  it("disconnects a client whose update is no text, and stores nothing of it", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const client = await joinBoard(id);
    await client.next();
    const code = new Promise<number>((resolve) => client.socket.once("close", resolve));
    client.send({ t: "update", data: { surprise: 1 } });
    expect(await code).toBe(1003);
    const reader = await joinBoard(id);
    expect((await reader.next()).entries).toEqual([]);
    reader.socket.close();
  });

  it("ignores a message type it does not know, as a newer page may send one", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const client = await joinBoard(id);
    await client.next();
    client.send({ t: "wave", data: 1 });
    client.send({ t: "update", data: "data-1" });
    expect(await client.next()).toEqual({ t: "ack", seq: 1 });
    client.socket.close();
  });

  it("ignores a compaction up to a position that is no whole number", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const client = await joinBoard(id);
    await client.next();
    for (let seq = 1; seq <= 2; seq++) client.send({ t: "update", data: `data-${seq}` });
    client.send({ t: "compact", upTo: 1.5, data: "snapshot" });
    client.send({ t: "update", data: "data-3" });
    for (let seq = 1; seq <= 3; seq++) expect(await client.next()).toEqual({ t: "ack", seq });
    const reader = await joinBoard(id);
    expect((await reader.next()).entries).toEqual([1, 2, 3].map((seq) => ({ seq, data: `data-${seq}` })));
    client.socket.close();
    reader.socket.close();
  });
});
