import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createConnection, createServer, type Server, type Socket } from "node:net";
import { join, resolve } from "node:path";
import WebSocket from "ws";

const SERVER = resolve(import.meta.dirname, "../server/server.ts");

/**
 * Loaded into every relay started here: it exits once the process that started it is gone, however that ended, as the
 * channel between the two closes then. Without it, the relays of an aborted test run would go on forever. It kills itself
 * because `process.exit()` first waits for work Node does in the background. For the same reason relays start without
 * `NODE_USE_SYSTEM_CA`: on a Mac it reads the keychain, which takes seconds while many start at once, and a relay that
 * refuses to start would exit only after that.
 */
const STOP_WITH_PARENT = `data:text/javascript,${encodeURIComponent('process.once("disconnect", () => process.kill(process.pid, "SIGKILL"));')}`;

/** A relay server running in a child process on a free port, storing boards in a fresh temporary directory. */
export type Relay = {
  port: number;
  dataDir: string;
  /** Everything the relay has printed since it (re)started. */
  output: () => string;
  restart: () => Promise<void>;
  stop: () => Promise<void>;
};

/** `distDir` replaces the relay's `dist/` folder, e.g. to give it a `version.json`; `env` adds settings such as `HEARTBEAT_MS`; `server` runs another server file than `server/server.ts`, e.g. the bundle. */
export async function startRelay(options: { distDir?: string; env?: Record<string, string>; server?: string } = {}): Promise<Relay> {
  const dataDir = await mkdtemp(join(tmpdir(), "tafel-test-"));
  const spawnRelay = (dir: string) => spawnRelayProcess(dir, options.distDir, options.env, options.server ?? SERVER);
  let running = await spawnRelay(dataDir).catch(async (error: unknown) => {
    await rm(dataDir, { recursive: true, force: true });
    throw error;
  });
  const relay: Relay = {
    port: running.port,
    dataDir,
    output: () => running.output(),
    restart: async () => {
      await running.kill();
      running = await spawnRelay(dataDir);
      relay.port = running.port;
    },
    stop: async () => {
      await running.kill();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
  return relay;
}

async function spawnRelayProcess(
  dir: string,
  distDir?: string,
  env: Record<string, string> = {},
  server: string = SERVER,
): Promise<{ port: number; output: () => string; kill: () => Promise<void> }> {
  const child: ChildProcess = spawn(process.execPath, ["--import", STOP_WITH_PARENT, server], {
    env: { ...process.env, NODE_USE_SYSTEM_CA: "0", PORT: "0", HOST: "127.0.0.1", DATA_DIR: dir, ...(distDir ? { DIST_DIR: distDir } : {}), ...env },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  const port = await new Promise<number>((resolvePort, reject) => {
    child.stdout!.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      const match = /listening on http:\/\/[^:]+:(\d+)/.exec(output);
      if (match) resolvePort(Number(match[1]));
    });
    child.stderr!.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("exit", (code) => reject(new Error(`Relay exited with ${code}: ${output}`)));
  });
  return {
    port,
    output: () => output,
    kill: async () => {
      const exited = new Promise((done) => child.once("exit", done));
      child.kill();
      await exited;
    },
  };
}

export const boardId = (): string => randomUUID();

export const verifierOf = (secret: string): string => Buffer.from(secret.padEnd(32, "x")).toString("base64");

/** Writes a board as the relay stores it: `<id>.json` with the verifier hash, and `<id>.log` with `log` as content. */
export async function writeBoard(dataDir: string, id: string, secret: string, log: string): Promise<void> {
  const verifierHash = createHash("sha256").update(Buffer.from(verifierOf(secret), "base64")).digest("hex");
  await writeFile(join(dataDir, `${id}.json`), JSON.stringify({ verifierHash, createdAt: Date.now() }));
  await writeFile(join(dataDir, `${id}.log`), log);
}

export type RawClient = {
  socket: WebSocket;
  next: () => Promise<Record<string, unknown>>;
  send: (message: object) => void;
  closed: Promise<void>;
};

/** A bare protocol client: sends `hello` and hands out the server's messages in order. `options` sets e.g. request headers. */
export async function connect(port: number, hello: Record<string, unknown>, options: WebSocket.ClientOptions = {}): Promise<RawClient> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/sync`, options);
  const inbox: Record<string, unknown>[] = [];
  const waiting: ((message: Record<string, unknown>) => void)[] = [];
  socket.on("message", (raw) => {
    const message = JSON.parse(raw.toString()) as Record<string, unknown>;
    const waiter = waiting.shift();
    if (waiter) waiter(message);
    else inbox.push(message);
  });
  const closed = new Promise<void>((done) => socket.on("close", () => done()));
  await new Promise((open, fail) => {
    socket.once("open", open);
    socket.once("error", fail);
  });
  const send = (message: object): void => socket.send(JSON.stringify(message));
  send({ t: "hello", client: 1, create: false, ...hello });
  const next = (): Promise<Record<string, unknown>> => {
    const queued = inbox.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolveMessage, reject) => {
      waiting.push(resolveMessage);
      void closed.then(() => reject(new Error("socket closed")));
    });
  };
  return { socket, next, send, closed };
}

/**
 * A TCP proxy to `port` that passes the relay's replies on at most `bytesPerSecond`, like a slow connection that keeps
 * receiving; after `stall()` it passes on nothing more, like a client that stopped reading.
 */
export async function slowProxy(
  port: number,
  bytesPerSecond: number,
): Promise<{ port: number; stall: () => void; stop: () => Promise<void> }> {
  const open = new Set<Socket>();
  const upstreams = new Set<Socket>();
  let stalled = false;
  const server: Server = createServer((downstream) => {
    const upstream = createConnection(port, "127.0.0.1");
    open.add(downstream).add(upstream);
    upstreams.add(upstream);
    downstream.pipe(upstream);
    upstream.on("data", (chunk: Buffer) => {
      upstream.pause();
      downstream.write(chunk);
      setTimeout(() => {
        if (!stalled) upstream.resume();
      }, (chunk.length / bytesPerSecond) * 1000).unref();
    });
    upstream.on("close", () => downstream.destroy());
    downstream.on("close", () => upstream.destroy());
    upstream.on("error", () => downstream.destroy());
    downstream.on("error", () => upstream.destroy());
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const address = server.address();
  return {
    port: typeof address === "object" && address ? address.port : 0,
    stall: () => {
      stalled = true;
      for (const upstream of upstreams) upstream.pause();
    },
    stop: () => {
      for (const socket of open) socket.destroy();
      return new Promise((stopped) => server.close(() => stopped()));
    },
  };
}

/** A line of a board's log as the relay writes it. */
export const entry = (seq: number): string => `${JSON.stringify({ seq, data: `data-${seq}` })}\n`;

/** What the relay tells every page in `/config`. */
export const configOf = async (port: number): Promise<Record<string, unknown>> =>
  (await fetch(`http://127.0.0.1:${port}/config`)).json() as Promise<Record<string, unknown>>;

/** The relay's first answer to a hello, after which the connection is closed. */
export async function answerTo(port: number, hello: Record<string, unknown>, options: WebSocket.ClientOptions = {}): Promise<unknown> {
  const client = await connect(port, hello, options);
  const { t } = await client.next();
  client.socket.close();
  return t;
}

/** Logs in with the right and a wrong password on a board that exists. */
export async function logins(target: Relay): Promise<{ right: Record<string, unknown>; wrong: Record<string, unknown> }> {
  const board = boardId();
  await writeBoard(target.dataDir, board, "secret", "");
  return { right: { board, verifier: verifierOf("secret") }, wrong: { board, verifier: verifierOf("wrong") } };
}
