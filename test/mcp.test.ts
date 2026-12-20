import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { request as httpRequest } from "node:http";
import { access, mkdir, readdir, writeFile } from "node:fs/promises";
import { connect as openSocket, type Socket } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkBoard } from "../server/boardChecks.ts";
import { openDraft, parseDraftLink, type DraftRef } from "../shared/drafts.ts";
import examples from "../mcp/examples.json";
import { startRelay, type Relay } from "./relay";

const ADDRESS = "http://127.0.0.1/tafel/";
const note = (id: string, x: number, more: object = {}) => ({ id, kind: "sticky", x, y: 0, w: 160, h: 160, text: `Note ${id}`, color: "#fff176", fontSize: 18, ...more });
const LINK = /http:\/\/127\.0\.0\.1\/tafel\/#draft=\S+/;

let relay: Relay;
beforeAll(async () => {
  relay = await startRelay({ env: { MCP: "on", PUBLIC_URL: ADDRESS } });
});
afterAll(() => relay.stop());

const url = (path = "mcp", one = relay): string => `http://127.0.0.1:${one.port}/tafel/${path}`;
type Result = { text: string; isError: boolean };

async function post(body: string, headers: Record<string, string> = {}, one = relay): Promise<{ status: number; json: any }> {
  const response = await fetch(url("mcp", one), { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : undefined };
}
async function call(tool: string, args: object = {}): Promise<Result> {
  const { json } = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }));
  return { text: json.result.content[0].text, isError: json.result.isError === true };
}
async function createDraft(items: unknown[] = [note("a", 0)]): Promise<{ link: string; ref: DraftRef; text: string }> {
  const { text } = await call("create_draft", { name: "Retro", items });
  const link = LINK.exec(text)![0];
  return { link, ref: parseDraftLink(link)!, text };
}
const sealedDraft = (ref: DraftRef): Promise<Response> => fetch(url(`drafts/${ref.id}`));
const draftOf = async (ref: DraftRef) => openDraft(new Uint8Array(await (await sealedDraft(ref)).arrayBuffer()), ref.key);

async function withClient<T>(mode: "legacy" | "auto", use: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: "test", version: "1" }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url())));
  try {
    return await use(client);
  } finally {
    await client.close();
  }
}

/** The status of a request with a `Host` or `Origin` that `fetch` would not send. */
const statusWith = (headers: Record<string, string>): Promise<number | undefined> =>
  new Promise((done, reject) => {
    const sent = httpRequest(url(), { method: "POST", headers: { "content-type": "application/json", ...headers } }, (response) => {
      response.resume();
      done(response.statusCode);
    });
    sent.on("error", reject);
    sent.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }));
  });

describe("switching MCP on and off", () => {
  it.each<Record<string, string>>([{}, { MCP: "off" }])("is off with %j, whatever PUBLIC_URL says, and then keeps no drafts", async (env) => {
    const off = await startRelay({ env: { PUBLIC_URL: ADDRESS, ...env } });
    try {
      const drafts = join(off.dataDir, "drafts");
      await mkdir(drafts);
      await writeFile(join(drafts, crypto.randomUUID()), "left over");
      await off.restart();
      expect((await post("{}", {}, off)).status).toBe(404);
      expect((await fetch(url(`drafts/${crypto.randomUUID()}`, off))).status).toBe(404);
      await expect(access(drafts)).rejects.toThrow();
    } finally {
      await off.stop();
    }
  });

  it.each(["tafel.example.org", "ftp://example.org/", ""])("refuses to start with PUBLIC_URL=%j", async (address) => {
    await expect(startRelay({ env: { PUBLIC_URL: address } })).rejects.toThrow(/PUBLIC_URL must be/);
  });

  it("refuses to start with MCP on but no PUBLIC_URL, and with another value for MCP", async () => {
    await expect(startRelay({ env: { MCP: "on" } })).rejects.toThrow(/MCP=on needs PUBLIC_URL/);
    await expect(startRelay({ env: { MCP: "https://example.org/", PUBLIC_URL: ADDRESS } })).rejects.toThrow(/MCP must be "on" or "off"/);
  });
});

describe("MCP endpoint", () => {
  it.each(["legacy", "auto"] as const)("serves the official client, %s", (mode) =>
    withClient(mode, async (client) => {
      expect(client.getServerVersion()?.name).toBe("tafel");
      const { tools } = await client.listTools();
      expect(tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint])).toEqual([
        ["read_guide", true],
        ["list_examples", true],
        ["read_example", true],
        ["create_draft", false],
        ["read_draft", true],
        ["change_draft", false],
      ]);
      const result = await client.callTool({ name: "create_draft", arguments: { name: "Grüße 世界", items: [note("a", 0)] } });
      expect(JSON.stringify(result.content)).toMatch(LINK);
    }),
  );

  it("hands out the guide", async () => {
    expect((await call("read_guide")).text).toContain("# How to write a Tafel board");
  });

  it("creates a draft whose link starts with PUBLIC_URL and opens with its key", async () => {
    const { ref } = await createDraft();
    const response = await sealedDraft(ref);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(await draftOf(ref)).toEqual({ format: "tafel", version: 1, name: "Retro", items: [note("a", 0)], revision: 1 });
  });

  it("says that the link is for the person and how to invite others, and when it expires", async () => {
    const { text } = await createDraft();
    expect(text).toMatch(/only for the person you are working for/);
    expect(text).toMatch(/Share/);
    expect(text).toMatch(/until \d{4}-\d\d-\d\d \d\d:\d\d UTC/);
  });

  it("changes the draft under the same link", async () => {
    const { link, ref } = await createDraft();
    const changed = await call("change_draft", { link, name: "Greener", update: [{ id: "a", color: "#a5d6a7" }], add: [note("b", 400)] });
    expect(changed.text).toContain(link);
    expect(await draftOf(ref)).toMatchObject({ name: "Greener", revision: 2, items: [{ id: "a", color: "#a5d6a7" }, { id: "b" }] });
    expect(JSON.parse((await call("read_draft", { link })).text)).toEqual({ name: "Greener", items: [note("a", 0, { color: "#a5d6a7" }), note("b", 400)] });
  });

  it("lists warnings but stores the draft", async () => {
    expect((await createDraft([note("a", 0), note("b", 80)])).text).toMatch(/"a" and "b" partly cover each other/);
  });

  it("returns errors as a tool result with isError, and stores nothing", async () => {
    const before = (await readdir(join(relay.dataDir, "drafts"))).length;
    for (const args of [{ name: "x", items: [note("a", 0, { color: "blue" })] }, { name: "x", items: "[]" }, {}]) {
      const result = await call("create_draft", args);
      expect(result.isError).toBe(true);
      expect(result.text).toMatch(/Nothing was stored/);
    }
    expect(await readdir(join(relay.dataDir, "drafts"))).toHaveLength(before);
    const { link, ref } = await createDraft();
    expect(await call("change_draft", { link, remove: ["x"] })).toMatchObject({ isError: true, text: expect.stringContaining('there is no item "x"') });
    expect((await draftOf(ref))?.revision).toBe(1);
  });

  it("says in words that a draft does not exist or the link is incomplete", async () => {
    const { link } = await createDraft();
    const missing = link.replace(/=[0-9a-f-]+\./, `=${crypto.randomUUID()}.`);
    for (const tool of ["read_draft", "change_draft"]) {
      expect(await call(tool, { link: missing })).toMatchObject({ isError: true, text: expect.stringMatching(/expired/) });
      expect(await call(tool, { link: link.slice(0, -4) })).toMatchObject({ isError: true, text: expect.stringMatching(/whole link/) });
      expect(await call(tool, { link: 5 })).toMatchObject({ isError: true });
    }
  });

  it("reads every listed example, in German where there is one", async () => {
    const list = (await call("list_examples")).text;
    for (const { id } of examples) {
      expect(list).toContain(id);
      const board = JSON.parse((await call("read_example", { id })).text);
      expect(checkBoard(board.name, board.items)).not.toHaveProperty("errors");
    }
    const german = JSON.parse((await call("read_example", { id: "impact-effort", language: "de" })).text);
    expect(german.name).not.toBe(JSON.parse((await call("read_example", { id: "impact-effort" })).text).name);
    expect((await call("read_example", { id: "kubernetes", language: "de" })).isError).toBe(false);
    for (const id of ["nope", "../guide", "__proto__", undefined]) expect((await call("read_example", { id })).isError).toBe(true);
  });

  it("answers 413 above 512 KB, 400 to what is not JSON, 403 for a foreign Origin, and goes on working", async () => {
    for (const size of [600 * 1024, 5 * 1024 * 1024]) {
      const tooLarge = await post("x".repeat(size));
      expect(tooLarge.status).toBe(413);
      expect(tooLarge.json.error.message).toMatch(/at most 256 KB/);
    }
    expect((await post("{")).status).toBe(400);
    expect(await statusWith({ origin: "https://evil.example" })).toBe(403);
    expect(await statusWith({ origin: "null" })).toBe(403);
    expect(await statusWith({ origin: `http://127.0.0.1:${relay.port}` })).toBe(403);
    expect(await statusWith({ origin: "https://127.0.0.1" })).toBe(403);
    expect(await statusWith({ origin: "http://127.0.0.1" })).toBe(200);
    expect((await fetch(url())).status).toBe(405);
  });

  it("answers at every domain that leads to it, with links to PUBLIC_URL", async () => {
    expect(await statusWith({ host: "other.example" })).toBe(200);
    expect(await statusWith({ host: "evil.example", origin: "https://evil.example" })).toBe(403);
    expect((await createDraft()).link.startsWith(ADDRESS)).toBe(true);
  });

  it("asks nobody to sign in", async () => {
    for (const path of ["mcp/.well-known/openid-configuration", ".well-known/oauth-protected-resource/mcp", ".well-known/oauth-authorization-server/tafel/mcp"]) {
      expect((await fetch(url(path))).status).toBe(404);
    }
  });

  describe("too many requests at once", () => {
    let proxied: Relay;
    beforeAll(async () => {
      proxied = await startRelay({ env: { MCP: "on", PUBLIC_URL: ADDRESS, TRUST_PROXY: "1" } });
    });
    afterAll(() => proxied.stop());

    /** Starts `count` requests from `address` and leaves each without the rest of its body. */
    const unfinished = async (count: number, address: (index: number) => string): Promise<Socket[]> => {
      const sockets: Socket[] = [];
      for (let i = 0; i < count; i++) {
        const half = `POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Forwarded-For: ${address(i)}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{`;
        const socket = openSocket(proxied.port, "127.0.0.1");
        socket.on("error", () => undefined);
        await new Promise<void>((sent) => socket.write(half, () => sent()));
        sockets.push(socket);
      }
      return sockets;
    };
    const ping = async (address: string): Promise<number> =>
      (await fetch(url("mcp", proxied), { method: "POST", headers: { "x-forwarded-for": address }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) })).status;

    it("answers 503 to the 101st request at once, and works again after", async () => {
      const sockets = await unfinished(100, (index) => `198.51.100.${index % 5}`);
      await expect.poll(() => ping("203.0.113.9")).toBe(503);
      for (const socket of sockets) socket.destroy();
      await expect.poll(() => ping("203.0.113.9")).toBe(200);
    });

    it("answers 503 to the 26th request of one address, while others are still served", async () => {
      const sockets = await unfinished(25, () => "198.51.100.7");
      await expect.poll(() => ping("198.51.100.7")).toBe(503);
      expect(await ping("203.0.113.9")).toBe(200);
      for (const socket of sockets) socket.destroy();
      await expect.poll(() => ping("198.51.100.7")).toBe(200);
    });
  });

  it("logs neither id, key nor text", async () => {
    const { link, ref } = await createDraft();
    await call("change_draft", { link, name: "Very secret" });
    await call("read_draft", { link });
    await fetch(url(`drafts/${crypto.randomUUID()}`));
    expect(relay.output()).toContain("draft");
    for (const secret of [ref.id, ref.key, "Very secret", "Retro", "Note a"]) expect(relay.output()).not.toContain(secret);
  });

  it("keeps drafts over a restart", async () => {
    const { ref } = await createDraft();
    await relay.restart();
    expect((await draftOf(ref))?.name).toBe("Retro");
  });
});
