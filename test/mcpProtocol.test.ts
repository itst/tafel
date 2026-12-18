import { describe, expect, it } from "vitest";
import { answer, type McpServer } from "../server/mcpProtocol.ts";

const NEW = "2026-07-28";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const server: McpServer = {
  info: { name: "tafel", version: "1" },
  instructions: "How to use it",
  tools: [{ name: "echo", title: "Echo", description: "Says it again", inputSchema: { type: "object" }, annotations: {} }],
  call: async (name, args) => ({ content: [{ type: "text", text: `${name} ${JSON.stringify(args)}` }] }),
};
const request = (method: string, params: object = {}, id: unknown = 1) => ({ jsonrpc: "2.0", id, method, params });
const modern = (method: string, params: object = {}, version = NEW) => request(method, { ...params, _meta: { [VERSION_KEY]: version } });
const headers = (method: string, more: object = {}) => ({ "mcp-protocol-version": NEW, "mcp-method": method, ...more });
const call = { name: "echo", arguments: { a: 1 } };
type Body = { id?: unknown; result?: Record<string, unknown>; error?: { code: number; data?: unknown } };
const ask = async (message: unknown, sent: object = {}): Promise<{ status: number; body?: Body }> => answer(message, sent as never, server);

describe("MCP protocol", () => {
  it.each([["2025-03-26"], ["2025-06-18"], ["2025-11-25"]])("initializes in %s when asked for it", async (version) => {
    const { status, body } = await ask(request("initialize", { protocolVersion: version }));
    expect(status).toBe(200);
    expect(body?.result).toEqual({ protocolVersion: version, capabilities: { tools: {} }, serverInfo: server.info, instructions: "How to use it" });
  });

  it("offers its newest version with a handshake to a client that asks for an unknown one", async () => {
    expect((await ask(request("initialize", { protocolVersion: "2031-01-01" }), { "mcp-protocol-version": "2031-01-01" })).body?.result?.protocolVersion).toBe("2025-11-25");
  });

  it("describes itself to clients without a handshake", async () => {
    const { body } = await ask(modern("server/discover"), headers("server/discover"));
    expect(body?.result).toMatchObject({ resultType: "complete", supportedVersions: [NEW], capabilities: { tools: {} }, instructions: "How to use it", _meta: { "io.modelcontextprotocol/serverInfo": server.info } });
  });

  it("lists and calls tools in both generations", async () => {
    expect((await ask(request("tools/list"))).body?.result).toEqual({ tools: server.tools });
    expect((await ask(modern("tools/list"), headers("tools/list"))).body?.result).toMatchObject({ resultType: "complete", tools: server.tools, cacheScope: "public" });
    const content = [{ type: "text", text: 'echo {"a":1}' }];
    expect((await ask(request("tools/call", call))).body).toEqual({ jsonrpc: "2.0", id: 1, result: { content } });
    expect((await ask(modern("tools/call", call), headers("tools/call", { "mcp-name": "echo" }))).body?.result).toEqual({ resultType: "complete", content });
  });

  it("reads a tool's name from a Base64 header", async () => {
    expect((await ask(modern("tools/call", call), headers("tools/call", { "mcp-name": `=?base64?${btoa("echo")}?=` }))).status).toBe(200);
  });

  it("accepts a notification without an answer", async () => {
    expect(await ask({ jsonrpc: "2.0", method: "notifications/initialized" })).toEqual({ status: 202 });
  });

  it("answers ping", async () => expect((await ask(request("ping"))).body?.result).toEqual({}));

  it.each<[string, unknown, object, number, number]>([
    ["a list", [request("ping")], {}, 400, -32600],
    ["null", null, {}, 400, -32600],
    ["another JSON-RPC version", { ...request("ping"), jsonrpc: "1.0" }, {}, 400, -32600],
    ["an id that is an object", request("ping", {}, {}), {}, 400, -32600],
    ["an unknown method, old", request("resources/list"), {}, 200, -32601],
    ["an unknown method, new", modern("resources/list"), headers("resources/list"), 404, -32601],
    ["an unknown tool", request("tools/call", { name: "constructor" }), {}, 200, -32602],
    ["an unknown old version", request("tools/list"), { "mcp-protocol-version": "2019-01-01" }, 400, -32600],
    ["a future version", modern("tools/list", {}, "2030-01-01"), headers("tools/list", { "mcp-protocol-version": "2030-01-01" }), 400, -32022],
    ["a missing method header", modern("tools/list"), { "mcp-protocol-version": NEW }, 400, -32020],
    ["another version in the header", modern("tools/list"), headers("tools/list", { "mcp-protocol-version": "2025-11-25" }), 400, -32020],
    ["another tool in the header", modern("tools/call", call), headers("tools/call", { "mcp-name": "other" }), 400, -32020],
  ])("refuses %s", async (_, message, sent, status, code) => {
    const answered = await ask(message, sent);
    expect([answered.status, answered.body?.error?.code]).toEqual([status, code]);
  });

  it("names the versions it speaks to a client from the future", async () => {
    const sent = headers("tools/list", { "mcp-protocol-version": "2030-01-01" });
    expect((await ask(modern("tools/list", {}, "2030-01-01"), sent)).body?.error?.data).toEqual({ supported: [NEW], requested: "2030-01-01" });
  });
});
