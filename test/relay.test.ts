import { request } from "node:http";
import { createConnection } from "node:net";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { MAX_PRESENCE_BYTES } from "../shared/protocol";
import { boardId, connect, slowProxy, startRelay, verifierOf, writeBoard, type RawClient, type Relay } from "./relay";

let relay: Relay;

beforeEach(async () => {
  relay = await startRelay();
});

afterEach(async () => {
  await relay.stop();
});

const entry = (seq: number): string => `${JSON.stringify({ seq, data: `data-${seq}` })}\n`;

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

describe("/config", () => {
  let dist: string;
  let withDist: Relay;

  beforeEach(async () => {
    dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    withDist = await startRelay({ distDir: dist });
  });

  afterEach(async () => {
    await withDist.stop();
    await rm(dist, { recursive: true, force: true });
  });

  const config = async (): Promise<Record<string, unknown>> =>
    (await fetch(`http://127.0.0.1:${withDist.port}/config`)).json() as Promise<Record<string, unknown>>;
  const writeVersion = (value: unknown): Promise<void> => writeFile(join(dist, "version.json"), JSON.stringify(value));

  it("reports the live build and its label", async () => {
    await writeVersion({ build: "0123456789ab", label: "0c6ee3e (main), deployed 2026-12-08 22:40 UTC" });
    expect(await config()).toMatchObject({ build: "0123456789ab", label: "0c6ee3e (main), deployed 2026-12-08 22:40 UTC" });
  });

  it("reads version.json on every request, without a restart", async () => {
    await writeVersion({ build: "0123456789ab" });
    expect((await config()).build).toBe("0123456789ab");
    await writeVersion({ build: "ba9876543210" });
    expect((await config()).build).toBe("ba9876543210");
  });

  it("omits both fields without version.json", async () => {
    const answer = await config();
    expect(answer).toHaveProperty("boardRetentionDays");
    expect(answer).not.toHaveProperty("build");
    expect(answer).not.toHaveProperty("label");
  });

  it("omits malformed values", async () => {
    await writeVersion({ build: "<script>", label: 3 });
    const answer = await config();
    expect(answer).not.toHaveProperty("build");
    expect(answer).not.toHaveProperty("label");
  });

  it("omits both fields when version.json is not JSON", async () => {
    await writeFile(join(dist, "version.json"), "{not json");
    expect(await config()).not.toHaveProperty("build");
  });
});

const configOf = async (port: number): Promise<Record<string, unknown>> =>
  (await fetch(`http://127.0.0.1:${port}/config`)).json() as Promise<Record<string, unknown>>;

describe("the handwriting font", () => {
  const shipped = join(import.meta.dirname, "../public/handwriting");

  it("is served from the app's folder and reported apart from the operator's fonts", async () => {
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await cp(shipped, join(dist, "handwriting"), { recursive: true });
    await writeFile(join(dist, "index.html"), "<p>");
    const withFont = await startRelay({ distDir: dist });
    try {
      const answer = await configOf(withFont.port);
      expect(answer).not.toHaveProperty("fonts");
      const font = answer.handwriting as Record<string, string>;
      expect(Object.keys(font)).toEqual(["name", "regular", "bold"]);
      const response = await fetch(`http://127.0.0.1:${withFont.port}/fonts/${font.bold}`);
      expect(Buffer.from(await response.arrayBuffer())).toEqual(await readFile(join(shipped, "bold.woff2")));
      expect((await fetch(`http://127.0.0.1:${withFont.port}/`)).headers.get("content-security-policy")).toContain("font-src 'self'");
      expect(withFont.output()).not.toContain("font");
    } finally {
      await withFont.stop();
      await rm(dist, { recursive: true, force: true });
    }
  });

  it("comes with its license", async () => {
    expect(await readFile(join(shipped, "OFL.txt"), "utf8")).toContain("SIL OPEN FONT LICENSE Version 1.1");
  });

  it("is not reported by a relay whose app folder has none", async () => {
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "index.html"), "<p>");
    const without = await startRelay({ distDir: dist });
    try {
      expect(await configOf(without.port)).not.toHaveProperty("handwriting");
      expect((await fetch(`http://127.0.0.1:${without.port}/`)).headers.get("content-security-policy")).not.toContain("font-src");
    } finally {
      await without.stop();
      await rm(dist, { recursive: true, force: true });
    }
  });
});

describe("the operator's fonts", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "tafel fonts "));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));
  const add = async (font: string, ...files: string[]): Promise<void> => {
    await mkdir(join(dir, font));
    for (const file of files) await writeFile(join(dir, font, file), `${font} ${file}`);
  };
  type Fonts = { fonts?: Record<string, string>[] };

  it("offers each folder as a font, whatever its name, and serves its files under addresses without names", async () => {
    await add("Company Sans", "regular.woff2", "bold.woff2", "italic.ttf", "bold-italic.otf", "LICENSE.txt", ".DS_Store");
    await add("Größe & \"Co\"; x", "Regular.WOFF2");
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "index.html"), "<p>");
    const withFonts = await startRelay({ distDir: dist, env: { FONTS_DIR: dir } });
    try {
      const { fonts } = (await configOf(withFonts.port)) as Fonts;
      expect(fonts!.map((font) => font.name)).toEqual(["Company Sans", "Größe & \"Co\"; x"]);
      expect(Object.keys(fonts![0])).toEqual(["name", "regular", "bold", "italic", "bold-italic"]);
      expect(Object.keys(fonts![1])).toEqual(["name", "regular"]);
      expect(fonts![0].bold).toMatch(/^[0-9a-f]{16}\.woff2$/);
      const response = await fetch(`http://127.0.0.1:${withFonts.port}/tafel/fonts/${fonts![0].bold}`);
      expect(response.headers.get("content-type")).toBe("font/woff2");
      expect(response.headers.get("cache-control")).toContain("immutable");
      expect(await response.text()).toBe("Company Sans bold.woff2");
      const page = await fetch(`http://127.0.0.1:${withFonts.port}/`);
      expect(page.headers.get("content-security-policy")).toContain("font-src 'self'");
      expect(withFonts.output()).toContain('ignored "LICENSE.txt"');
      expect(withFonts.output()).not.toContain("DS_Store");
    } finally {
      await withFonts.stop();
      await rm(dist, { recursive: true, force: true });
    }
  });

  it("serves nothing but the fonts it found", async () => {
    await add("A", "regular.woff2", "notes.txt");
    const withFonts = await startRelay({ env: { FONTS_DIR: dir } });
    try {
      for (const path of ["A/regular.woff2", "A/notes.txt", "0123456789abcdef.woff2", "..%2fA%2fregular.woff2", "constructor"])
        expect((await fetch(`http://127.0.0.1:${withFonts.port}/fonts/${path}`)).status).toBe(404);
    } finally {
      await withFonts.stop();
    }
  });

  it("leaves out fonts named like a built-in one or without a regular style, and says so", async () => {
    for (const name of ["Standard", "serif", "Handwriting", "MONO"]) await add(name, "regular.woff2");
    await add("Only Bold", "bold.woff2");
    await add("Good", "regular.woff2");
    const withFonts = await startRelay({ env: { FONTS_DIR: dir } });
    try {
      expect(((await configOf(withFonts.port)) as Fonts).fonts!.map((font) => font.name)).toEqual(["Good"]);
      for (const name of ["Standard", "serif", "Handwriting", "MONO", "Only Bold"]) expect(withFonts.output()).toContain(`font "${name}" left out`);
    } finally {
      await withFonts.stop();
    }
  });

  it("says nothing of fonts without FONTS_DIR, and refuses to start if it cannot be read", async () => {
    expect(await configOf(relay.port)).not.toHaveProperty("fonts");
    await expect(startRelay({ env: { FONTS_DIR: join(dir, "missing") } })).rejects.toThrow("FONTS_DIR");
  });
});

describe("the operator's notice", () => {
  it("reports NOTICE, trimmed, in /config", async () => {
    const withNotice = await startRelay({ env: { NOTICE: "  Internal use only  " } });
    try {
      expect(await configOf(withNotice.port)).toMatchObject({ notice: "Internal use only" });
    } finally {
      await withNotice.stop();
    }
  });

  it("has no notice field without NOTICE, or with a blank one", async () => {
    expect(await configOf(relay.port)).not.toHaveProperty("notice");
    const blank = await startRelay({ env: { NOTICE: "   " } });
    try {
      expect(await configOf(blank.port)).not.toHaveProperty("notice");
    } finally {
      await blank.stop();
    }
  });

  it("refuses to start with a notice longer than 300 characters", async () => {
    await expect(startRelay({ env: { NOTICE: "x".repeat(301) } })).rejects.toThrow("NOTICE must be at most 300 characters");
  });
});

describe("a relay that moved", () => {
  const movedTo = "https://new.example/app/";
  const configAt = async (port: number, host: string): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      request({ host: "127.0.0.1", port, path: "/config", headers: { host } }, (response) => {
        let body = "";
        response.on("data", (chunk: Buffer) => (body += chunk.toString()));
        response.on("end", () => resolve(JSON.parse(body) as Record<string, unknown>));
      })
        .on("error", reject)
        .end();
    });

  it("reports MOVED_TO to those who come by another address, not to those already at the new one", async () => {
    const moved = await startRelay({ env: { MOVED_TO: movedTo } });
    try {
      expect(await configAt(moved.port, "old.example")).toMatchObject({ movedTo });
      expect(await configAt(moved.port, "new.example")).not.toHaveProperty("movedTo");
      expect(await configAt(moved.port, "New.Example")).not.toHaveProperty("movedTo");
    } finally {
      await moved.stop();
    }
  });

  it("has no movedTo field without MOVED_TO", async () => {
    expect(await configOf(relay.port)).not.toHaveProperty("movedTo");
  });

  it("refuses to start when MOVED_TO is not a web address", async () => {
    for (const value of ["new.example", "javascript:alert(1)"]) {
      await expect(startRelay({ env: { MOVED_TO: value } })).rejects.toThrow("MOVED_TO must be");
    }
  });
});

describe("a relay with a privacy policy", () => {
  const privacyUrl = "https://example.org/privacy.html";

  it("reports PRIVACY_URL", async () => {
    const withPolicy = await startRelay({ env: { PRIVACY_URL: privacyUrl } });
    try {
      expect(await configOf(withPolicy.port)).toMatchObject({ privacyUrl });
    } finally {
      await withPolicy.stop();
    }
  });

  it("has no privacyUrl field without PRIVACY_URL", async () => {
    expect(await configOf(relay.port)).not.toHaveProperty("privacyUrl");
  });

  it("refuses to start when PRIVACY_URL is not a web address", async () => {
    for (const value of ["example.org/privacy.html", "javascript:alert(1)"]) {
      await expect(startRelay({ env: { PRIVACY_URL: value } })).rejects.toThrow("PRIVACY_URL must be");
    }
  });
});

describe("app files", () => {
  let dist: string;
  let withDist: Relay;

  beforeEach(async () => {
    dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "manifest.webmanifest"), '{"name":"Tafel"}');
    await writeFile(join(dist, "icon-512.png"), "png");
    withDist = await startRelay({ distDir: dist });
  });

  afterEach(async () => {
    await withDist.stop();
    await rm(dist, { recursive: true, force: true });
  });

  it("serves the web app manifest and its icons, also below a path prefix", async () => {
    for (const path of ["/manifest.webmanifest", "/mobile/manifest.webmanifest"]) {
      const response = await fetch(`http://127.0.0.1:${withDist.port}${path}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/manifest+json");
      expect(await response.json()).toEqual({ name: "Tafel" });
    }
    const icon = await fetch(`http://127.0.0.1:${withDist.port}/mobile/icon-512.png`);
    expect(icon.headers.get("content-type")).toBe("image/png");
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

/** The relay's first answer to a hello, after which the connection is closed. */
async function answerTo(port: number, hello: Record<string, unknown>, options: WebSocket.ClientOptions = {}): Promise<unknown> {
  const client = await connect(port, hello, options);
  const { t } = await client.next();
  client.socket.close();
  return t;
}

/** Logs in with the right and a wrong password on a board that exists. */
async function logins(target: Relay): Promise<{ right: Record<string, unknown>; wrong: Record<string, unknown> }> {
  const board = boardId();
  await writeBoard(target.dataDir, board, "secret", "");
  return { right: { board, verifier: verifierOf("secret") }, wrong: { board, verifier: verifierOf("wrong") } };
}

describe("limiting failed logins", () => {
  const MAX_FAILURES = 10;
  const from = (forwarded: string): WebSocket.ClientOptions => ({ headers: { "x-forwarded-for": forwarded } });

  it("tells an address with too many wrong passwords to wait, also when the password is right", async () => {
    const { right, wrong } = await logins(relay);
    for (let i = 0; i < MAX_FAILURES; i++) expect(await answerTo(relay.port, wrong)).toBe("denied");
    expect(await answerTo(relay.port, right)).toBe("limited");
  });

  it("limits wrong passwords sent all at once", async () => {
    const { wrong } = await logins(relay);
    const answers = await Promise.all(Array.from({ length: 3 * MAX_FAILURES }, () => answerTo(relay.port, wrong)));
    expect(answers.filter((answer) => answer === "denied")).toHaveLength(MAX_FAILURES);
  });

  it("counts by the address the proxy saw, not by one the client claims", async () => {
    const proxied = await startRelay({ env: { TRUST_PROXY: "1" } });
    try {
      const { right, wrong } = await logins(proxied);
      for (let i = 0; i < MAX_FAILURES; i++) await answerTo(proxied.port, wrong, from(`10.0.0.${i}, 198.51.100.7`));
      expect(await answerTo(proxied.port, right, from("10.0.1.1, 198.51.100.7"))).toBe("limited");
      expect(await answerTo(proxied.port, right, from("198.51.100.7, 203.0.113.9"))).toBe("welcome");
    } finally {
      await proxied.stop();
    }
  });

  it("skips the addresses of further trusted proxies", async () => {
    const proxied = await startRelay({ env: { TRUST_PROXY: "2" } });
    try {
      const { right, wrong } = await logins(proxied);
      for (let i = 0; i < MAX_FAILURES; i++) await answerTo(proxied.port, wrong, from(`10.0.0.${i}, 198.51.100.7, 192.0.2.1`));
      expect(await answerTo(proxied.port, right, from("198.51.100.7, 192.0.2.1"))).toBe("limited");
      expect(await answerTo(proxied.port, right, from("203.0.113.9, 192.0.2.1"))).toBe("welcome");
    } finally {
      await proxied.stop();
    }
  });

  it("refuses to start when TRUST_PROXY is not a number of proxies", async () => {
    await expect(startRelay({ env: { TRUST_PROXY: "yes" } })).rejects.toThrow("TRUST_PROXY");
  });
});

describe("who may connect and create", () => {
  it("refuses a page from another site, and accepts its own behind a proxy that passes on the host", async () => {
    const { right } = await logins(relay);
    const origin = "https://example.com";
    await expect(answerTo(relay.port, right, { origin })).rejects.toThrow("403");
    expect(await answerTo(relay.port, right, { origin, headers: { host: "example.com" } })).toBe("welcome");
  });

  it("creates a board only with the right token, and calls a board nobody created missing", async () => {
    const withToken = await startRelay({ env: { CREATE_TOKEN: "token" } });
    try {
      const hello = { board: boardId(), verifier: verifierOf("secret") };
      expect(await answerTo(withToken.port, { ...hello, create: true, token: "guess" })).toBe("denied");
      expect(await answerTo(withToken.port, hello)).toBe("missing");
      expect(await answerTo(withToken.port, { ...hello, create: true, token: "token" })).toBe("welcome");
      expect(await answerTo(withToken.port, hello)).toBe("welcome");
    } finally {
      await withToken.stop();
    }
  });
});

describe("named create tokens", () => {
  const withEnv = async (env: Record<string, string>, test: (relay: Relay) => Promise<void>): Promise<void> => {
    const other = await startRelay({ env });
    try {
      await test(other);
    } finally {
      await other.stop();
    }
  };
  const creating = (token: string): Record<string, unknown> => ({ board: boardId(), verifier: verifierOf("secret"), create: true, token });
  it("creates a board with either of two named tokens and not with a third", async () => {
    await withEnv({ CREATE_TOKENS: "anna:first-token, team_2:second-token" }, async ({ port }) => {
      expect(await answerTo(port, creating("first-token"))).toBe("welcome");
      expect(await answerTo(port, creating("second-token"))).toBe("welcome");
      expect(await answerTo(port, creating("third-token"))).toBe("denied");
      expect(await answerTo(port, creating("anna"))).toBe("denied");
      expect(await answerTo(port, creating(""))).toBe("denied");
      expect(await configOf(port)).toMatchObject({ createTokenRequired: true });
    });
  });

  it("still accepts CREATE_TOKEN alone, and next to named tokens", async () => {
    await withEnv({ CREATE_TOKEN: "old-token" }, async ({ port }) => {
      expect(await answerTo(port, creating("old-token"))).toBe("welcome");
    });
    await withEnv({ CREATE_TOKEN: "old-token", CREATE_TOKENS: "anna:first-token" }, async ({ port }) => {
      expect(await answerTo(port, creating("old-token"))).toBe("welcome");
      expect(await answerTo(port, creating("first-token"))).toBe("welcome");
    });
  });

  it("logs which token created a board", async () => {
    await withEnv({ CREATE_TOKENS: "anna:first-token,ben:second-token" }, async (named) => {
      const hello = creating("first-token");
      expect(await answerTo(named.port, hello)).toBe("welcome");
      await expect.poll(() => named.output()).toContain(`Created board ${String(hello.board)} (token "anna")`);
      expect(named.output()).not.toContain("first-token");
    });
    const hello = creating("");
    expect(await answerTo(relay.port, hello)).toBe("welcome");
    await expect.poll(() => relay.output()).toContain(`Created board ${String(hello.board)}\n`);
  });

  it("requires no token without any, and says so", async () => {
    expect(await configOf(relay.port)).toMatchObject({ createTokenRequired: false });
  });

  it("refuses to start with two tokens of one name, a malformed entry or a token that is too long", { timeout: 20_000 }, async () => {
    await expect(startRelay({ env: { CREATE_TOKENS: "anna:one,anna:two" } })).rejects.toThrow('CREATE_TOKENS names "anna" twice');
    await expect(startRelay({ env: { CREATE_TOKEN: "one", CREATE_TOKENS: "default:two" } })).rejects.toThrow('"default" twice');
    await expect(startRelay({ env: { CREATE_TOKENS: "no-colon" } })).rejects.toThrow("CREATE_TOKENS");
    await expect(startRelay({ env: { CREATE_TOKENS: "bad name:token" } })).rejects.toThrow("CREATE_TOKENS");
    await expect(startRelay({ env: { CREATE_TOKENS: "anna:" } })).rejects.toThrow("CREATE_TOKENS");
    await expect(startRelay({ env: { CREATE_TOKENS: `anna:${"x".repeat(257)}` } })).rejects.toThrow("CREATE_TOKENS");
  });

  it("never prints a token when it refuses to start", async () => {
    await expect(startRelay({ env: { CREATE_TOKENS: "anna:secret-one,anna:secret-two" } })).rejects.not.toThrow("secret-one");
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

  it("creates a fresh board for an id that is in the trash, and the trash copy is gone", async () => {
    const board = boardId();
    await putInTrash(board, 1);
    const hello = { board, verifier: verifierOf("another secret") };
    expect(await answerTo(relay.port, hello)).toBe("missing");
    const creator = await connect(relay.port, { ...hello, create: true });
    expect(await creator.next()).toMatchObject({ t: "welcome", entries: [] });
    creator.socket.close();
    expect(await trashed()).toEqual([]);
    expect(await filesOf(board)).toEqual([`${board}.json`, `${board}.log`]);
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

describe("limiting wrong passwords per board", () => {
  const MAX_FAILURES = 10;
  const MAX_ADDRESS_FAILURES = 100;

  it("keeps an address that mistyped one board's password too often out of that board only", async () => {
    const mistyped = await logins(relay);
    const other = await logins(relay);
    for (let i = 0; i < MAX_FAILURES; i++) expect(await answerTo(relay.port, mistyped.wrong)).toBe("denied");
    expect(await answerTo(relay.port, mistyped.right)).toBe("limited");
    expect(await answerTo(relay.port, other.right)).toBe("welcome");
  });

  it("makes an address wait that tries wrong passwords on many boards", { timeout: 20_000 }, async () => {
    const perBoard = MAX_FAILURES - 1;
    for (let tried = 0; tried < MAX_ADDRESS_FAILURES; ) {
      const { wrong } = await logins(relay);
      for (let i = 0; i < perBoard && tried < MAX_ADDRESS_FAILURES; i++, tried++) expect(await answerTo(relay.port, wrong)).toBe("denied");
    }
    expect(await answerTo(relay.port, (await logins(relay)).right)).toBe("limited");
  });

  it("still counts wrong create tokens by address, whatever board they name", async () => {
    const withToken = await startRelay({ env: { CREATE_TOKEN: "token" } });
    try {
      const guess = (): Record<string, unknown> => ({ board: boardId(), verifier: verifierOf("secret"), create: true, token: "guess" });
      for (let i = 0; i < MAX_FAILURES; i++) expect(await answerTo(withToken.port, guess())).toBe("denied");
      expect(await answerTo(withToken.port, { ...guess(), token: "token" })).toBe("limited");
    } finally {
      await withToken.stop();
    }
  });

  it("warns once when a proxy's header arrives although TRUST_PROXY is 0", async () => {
    const { right } = await logins(relay);
    const proxied = { headers: { "x-forwarded-for": "203.0.113.9" } };
    expect(await answerTo(relay.port, right)).toBe("welcome");
    expect(relay.output()).not.toContain("X-Forwarded-For");
    expect(await answerTo(relay.port, right, proxied)).toBe("welcome");
    expect(await answerTo(relay.port, right, proxied)).toBe("welcome");
    expect(relay.output().split("X-Forwarded-For")).toHaveLength(2);
    expect(relay.output()).toContain("TRUST_PROXY");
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

describe("HEAD requests", () => {
  it("answers like GET without a body, for the page, the config and app files", async () => {
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "index.html"), "<!doctype html><title>Tafel</title>");
    await writeFile(join(dist, "icon-512.png"), "png");
    const withDist = await startRelay({ distDir: dist });
    try {
      for (const path of ["/", "/config", "/icon-512.png"]) {
        const head = await fetch(`http://127.0.0.1:${withDist.port}${path}`, { method: "HEAD" });
        const get = await fetch(`http://127.0.0.1:${withDist.port}${path}`);
        expect(head.status).toBe(200);
        expect(head.headers.get("content-type")).toBe(get.headers.get("content-type"));
        expect(await head.text()).toBe("");
      }
      expect((await fetch(`http://127.0.0.1:${withDist.port}/`, { method: "POST" })).status).toBe(404);
    } finally {
      await withDist.stop();
      await rm(dist, { recursive: true, force: true });
    }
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

describe("a wrong password", () => {
  it("is turned away before the board's log is read", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const log = join(relay.dataDir, `${id}.log`);
    await rm(log);
    await mkdir(log);
    expect(await answerTo(relay.port, { board: id, verifier: verifierOf("wrong") })).toBe("denied");
  });

  it("is still turned away while the board is open", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const member = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    await member.next();
    expect(await answerTo(relay.port, { board: id, verifier: verifierOf("wrong") })).toBe("denied");
    member.socket.close();
  });
});

describe("a request that fails", () => {
  it("is logged without the id of a draft in its address", async () => {
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    const bare = await startRelay({ distDir: dist });
    try {
      const response = await fetch(`http://127.0.0.1:${bare.port}/drafts/0123456789abcdef/?also=secret`);
      expect(response.status).toBe(500);
      await expect.poll(() => bare.output()).toContain("/drafts/…");
      expect(bare.output()).not.toContain("0123456789abcdef");
      expect(bare.output()).not.toContain("secret");
    } finally {
      await bare.stop();
      await rm(dist, { recursive: true, force: true });
    }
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
