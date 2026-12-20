import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boardId, connect, startRelay, verifierOf, type Relay } from "./relay";

const ROOT = resolve(import.meta.dirname, "..");
const run = promisify(execFile);

type Build = { dir: string; html: string; version: unknown };

async function build(): Promise<Build> {
  const dir = await mkdtemp(join(tmpdir(), "tafel-build-"));
  await run("npx", ["vite", "build", "--outDir", dir, "--emptyOutDir", "--logLevel", "error"], { cwd: ROOT });
  await run("npx", ["vite", "build", "-c", "vite.server.config.ts", "--outDir", dir, "--logLevel", "error"], { cwd: ROOT });
  return {
    dir,
    html: await readFile(join(dir, "index.html"), "utf8"),
    version: JSON.parse(await readFile(join(dir, "version.json"), "utf8")),
  };
}

let first: Build | undefined;
let second: Build | undefined;
let relay: Relay | undefined;

beforeAll(async () => {
  first = await build();
  second = await build();
  relay = await startRelay({ server: join(first.dir, "server.js") });
}, 120_000);

afterAll(async () => {
  await relay?.stop();
  for (const done of [first, second]) if (done) await rm(done.dir, { recursive: true, force: true });
});

describe("build id", () => {
  it("writes version.json with a 12-character hex build id", () => {
    expect(first!.version).toEqual({ build: expect.stringMatching(/^[0-9a-f]{12}$/) });
  });

  it("gives identical code an identical id", () => {
    expect(second!.version).toEqual(first!.version);
  });

  it("puts the build id into the page", () => {
    expect(first!.html).toContain((first!.version as { build: string }).build);
  });

  it("leaves no placeholder in the page", () => {
    expect(first!.html).not.toContain("__TAFEL_BUILD_ID__");
  });
});

describe("relay bundle", () => {
  const buildId = () => (first!.version as { build: string }).build;

  it("writes server.js and THIRD-PARTY-LICENSES.txt next to the page", async () => {
    expect(await readdir(first!.dir)).toEqual(
      expect.arrayContaining(["index.html", "version.json", "server.js", "THIRD-PARTY-LICENSES.txt"]),
    );
    expect((await readdir(join(first!.dir, "handwriting"))).sort()).toEqual(["OFL.txt", "bold.woff2", "regular.woff2"]);
  });

  it("writes a package.json that makes server.js an ES module", async () => {
    expect(JSON.parse(await readFile(join(first!.dir, "package.json"), "utf8"))).toEqual({ type: "module" });
  });

  it("ships no source map", async () => {
    expect(await readdir(first!.dir)).not.toContain("server.js.map");
  });

  it("lists ws in THIRD-PARTY-LICENSES.txt", async () => {
    expect(await readFile(join(first!.dir, "THIRD-PARTY-LICENSES.txt"), "utf8")).toMatch(/^ws \d+\.\d+\.\d+, MIT License$/m);
  });

  it("ships nothing else of others, also with the endpoint for AI assistants", async () => {
    const licenses = await readFile(join(first!.dir, "THIRD-PARTY-LICENSES.txt"), "utf8");
    expect(licenses.match(/^\S+ \d+\.\d+\.\d+, .* License$/gm)).toHaveLength(1);
  });

  it("brings the guide and the examples for AI assistants along", async () => {
    const open = await startRelay({ server: join(first!.dir, "server.js"), env: { MCP: "on", PUBLIC_URL: "http://127.0.0.1/" } });
    try {
      const call = async (name: string, args: object = {}): Promise<string> => {
        const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
        const response = await fetch(`http://127.0.0.1:${open.port}/mcp`, { method: "POST", body });
        return ((await response.json()) as { result: { content: { text: string }[] } }).result.content[0].text;
      };
      expect(await call("read_guide")).toContain("# How to write a Tafel board");
      expect(await call("list_examples")).toContain("kubernetes (en)");
      expect(await call("read_example", { id: "retrospective", language: "de" })).toContain('"items"');
    } finally {
      await open.stop();
    }
  });

  it("starts from a folder without node_modules", () => {
    expect(relay!.port).toBeGreaterThan(0);
  });

  it("serves the page without DIST_DIR", async () => {
    const response = await fetch(`http://127.0.0.1:${relay!.port}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(await response.text()).toContain(buildId());
  });

  it("allows exactly the page's own inline scripts, sockets to this host only, and no HTML sinks", async () => {
    const response = await fetch(`http://127.0.0.1:${relay!.port}/`);
    const policy = response.headers.get("content-security-policy") ?? "";
    const scripts = [...(await response.text()).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)].map(([, body]) => body);
    expect(scripts.length).toBeGreaterThan(0);
    const hashes = scripts.map((body) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`);
    expect(policy).toContain(`script-src ${hashes.join(" ")};`);
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain(`connect-src 'self' wss://127.0.0.1:${relay!.port} ws://127.0.0.1:${relay!.port};`);
    expect(policy).toContain("require-trusted-types-for 'script'");
    expect(policy).toContain("trusted-types 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'none'");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("reports the build and retention in /config", async () => {
    expect(await (await fetch(`http://127.0.0.1:${relay!.port}/config`)).json()).toMatchObject({
      createTokenRequired: false,
      boardRetentionDays: 7,
      build: buildId(),
    });
  });

  it("accepts a new board over /sync", async () => {
    const client = await connect(relay!.port, { board: boardId(), verifier: verifierOf("bundle-test-secret"), create: true });
    expect((await client.next()).t).toBe("welcome");
    client.socket.close();
  });
});
