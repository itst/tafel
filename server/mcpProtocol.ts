import type { IncomingHttpHeaders } from "node:http";
import { isPlainObject } from "../shared/boardItems.ts";

/**
 * The Model Context Protocol as far as a server with nothing but tools needs it, without sessions or streams: one
 * request, one JSON answer. Clients speak either the version of 2026-07-28, where every request says its version and
 * there is no handshake, or one of those before it, which start with `initialize`.
 */

const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const SERVER_KEY = "io.modelcontextprotocol/serverInfo";
/** How long a client may keep the list of tools, in milliseconds. */
const LIST_TTL_MS = 5 * 60 * 1000;

export const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;

type Fields = Record<string, unknown>;
export type Tool = { name: string; title: string; description: string; inputSchema: object; annotations: object };
export type ToolResult = { content: { type: "text"; text: string }[]; isError?: true };
export type McpServer = {
  info: { name: string; version: string };
  instructions: string;
  tools: Tool[];
  call(name: string, args: Fields): Promise<ToolResult>;
};
export type Answer = { status: number; body?: object };

/** An error as JSON-RPC wants it; without `id` when the request had none that can be repeated. */
export const failure = (status: number, code: number, message: string, id?: string | number, data?: object): Answer => ({
  status,
  body: { jsonrpc: "2.0", ...(id === undefined ? {} : { id }), error: { code, message, ...(data ? { data } : {}) } },
});

/** A header's value; one that is not plain ASCII arrives as `=?base64?…?=`. */
function headerValue(value: unknown): unknown {
  const encoded = typeof value === "string" ? /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/.exec(value) : null;
  return encoded ? Buffer.from(encoded[1], "base64").toString("utf8") : value;
}

/** The header that contradicts the body: in the newest protocol each request repeats its version, method and tool there. */
function mismatch(headers: IncomingHttpHeaders, method: string, params: Fields, version: unknown): string | undefined {
  if (headers["mcp-protocol-version"] !== version) return "MCP-Protocol-Version";
  if (headers["mcp-method"] !== method) return "Mcp-Method";
  return method === "tools/call" && headerValue(headers["mcp-name"]) !== params.name ? "Mcp-Name" : undefined;
}

/** Answers one message of a client; `body` is absent for a notification, which expects no answer. */
export async function answer(message: unknown, headers: IncomingHttpHeaders, server: McpServer): Promise<Answer> {
  if (!isPlainObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return failure(400, INVALID_REQUEST, "Expected one JSON-RPC 2.0 request");
  }
  const { id, method } = message;
  if (id === undefined) return { status: 202 };
  if (typeof id !== "string" && typeof id !== "number") return failure(400, INVALID_REQUEST, "The id must be a string or a number");
  const params = isPlainObject(message.params) ? message.params : {};
  const version = isPlainObject(params._meta) ? params._meta[VERSION_KEY] : undefined;
  const modern = version !== undefined;
  const announced = headers["mcp-protocol-version"];
  if (modern) {
    const header = mismatch(headers, method, params, version);
    if (header) return failure(400, HEADER_MISMATCH, `Header mismatch: ${header} does not match the request body`, id);
    if (version !== MODERN) return failure(400, UNSUPPORTED_VERSION, "Unsupported protocol version", id, { supported: [MODERN], requested: version });
  } else if (method !== "initialize" && typeof announced === "string" && !LEGACY.includes(announced)) {
    return failure(400, INVALID_REQUEST, `Unsupported protocol version; supported are ${LEGACY.join(", ")}`, id);
  }

  const success = (result: object): Answer => ({ status: 200, body: { jsonrpc: "2.0", id, result: modern ? { resultType: "complete", ...result } : result } });
  const cacheable = modern ? { ttlMs: LIST_TTL_MS, cacheScope: "public" } : {};
  const { info, instructions, tools } = server;
  if (method === "tools/list") return success({ tools, ...cacheable });
  if (method === "tools/call") {
    const tool = tools.find(({ name }) => name === params.name);
    if (!tool) return failure(200, INVALID_PARAMS, "Unknown tool", id);
    return success(await server.call(tool.name, isPlainObject(params.arguments) ? params.arguments : {}));
  }
  if (modern && method === "server/discover") {
    return success({ supportedVersions: [MODERN], capabilities: { tools: {} }, instructions, _meta: { [SERVER_KEY]: info }, ...cacheable });
  }
  if (!modern && method === "initialize") {
    const protocolVersion = LEGACY.find((one) => one === params.protocolVersion) ?? LEGACY[0];
    return success({ protocolVersion, capabilities: { tools: {} }, serverInfo: info, instructions });
  }
  if (!modern && method === "ping") return success({});
  return failure(modern ? 404 : 200, METHOD_NOT_FOUND, "Method not found", id);
}
