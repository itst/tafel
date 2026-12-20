import type { IncomingMessage, ServerResponse } from "node:http";
import { draftHash, parseDraftLink, type DraftRef } from "../shared/drafts.ts";
import { checkBoard, type Changes } from "./boardChecks.ts";
import { DRAFT_LIFETIME_MS, type DraftStore } from "./draftStore.ts";
import type { Examples } from "./examples.ts";
import { answer, failure, INVALID_REQUEST, type McpServer, type Tool, type ToolResult } from "./mcpProtocol.ts";

/** Room for a draft of `MAX_DRAFT_BYTES` whose JSON is written less compactly. */
const MAX_BODY_BYTES = 512 * 1024;
/** Up to this size a body that is too large is still received, since a client that cannot finish sending may never read the answer. */
const MAX_RECEIVED_BYTES = 16 * 1024 * 1024;
const TOO_LARGE = "The request is too large: a board may have at most 256 KB. Use fewer items or shorter paths.";
const MAX_RUNNING = 100;
/** Of those, how many one address may have running: hosted assistants share a few addresses, but none needs them all. */
const MAX_RUNNING_PER_ADDRESS = 25;
const BODY_TIMEOUT_MS = 30_000;
const PARSE_ERROR = -32700;

const INSTRUCTIONS =
  "Tafel is an online whiteboard for workshops and diagrams. These tools turn what the person asks for into a finished board and return a link that opens it. " +
  "You design the board yourself, in Tafel's JSON format: first call read_guide, then perhaps read_example for a similar board, then create_draft. " +
  "Repair what its answer warns about with change_draft, and give the person the link.";

const READS = { readOnlyHint: true, openWorldHint: false };
const ITEMS = { type: "array", items: { type: "object" } };
const LINK = { type: "string", description: "The whole link that create_draft returned, including the part after #" };

const TOOLS: Tool[] = [
  {
    name: "read_guide",
    title: "Read how to write a Tafel board",
    description: "The format of a Tafel board, how to arrange one, colors and two samples. Read it before create_draft and change_draft.",
    inputSchema: { type: "object", properties: {} },
    annotations: READS,
  },
  {
    name: "list_examples",
    title: "List example boards",
    description: "Finished boards to learn from: workshop templates, flows, architecture, a matrix, pictures.",
    inputSchema: { type: "object", properties: {} },
    annotations: READS,
  },
  {
    name: "read_example",
    title: "Read an example board",
    description: "One example board as JSON, to see how a good board of that kind is arranged.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "An id from list_examples" },
        language: { type: "string", enum: ["en", "de"], description: "Language of the texts; English where there is no German version" },
      },
      required: ["id"],
    },
    annotations: READS,
  },
  {
    name: "create_draft",
    title: "Create a Tafel board",
    description: "Stores a board you designed and returns a link that opens it in Tafel. Call read_guide first: items that do not follow it are refused. Read the warnings in the answer.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "The board's name, in the person's language" },
        items: { ...ITEMS, description: "All items of the board as the guide describes them, the lowest layer first" },
      },
      required: ["name", "items"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "read_draft",
    title: "Read a board you created",
    description: "The current items of a draft as JSON. It does not contain what the person changed after opening the link.",
    inputSchema: { type: "object", properties: { link: LINK }, required: ["link"] },
    annotations: READS,
  },
  {
    name: "change_draft",
    title: "Change a board you created",
    description: "Changes a draft under the same link. Send only what changes, for example just the new color of each item.",
    inputSchema: {
      type: "object",
      properties: {
        link: LINK,
        name: { type: "string", description: "A new name for the board" },
        update: { ...ITEMS, description: 'Fields to change, by id, such as [{ "id": "boat", "color": "#2e7d32" }]; null removes a field' },
        remove: { type: "array", items: { type: "string" }, description: "Ids of items to remove; their arrows go too" },
        add: { ...ITEMS, description: "Whole new items, placed on top of the others" },
      },
      required: ["link"],
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
];

const said = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const refused = (text: string): ToolResult => ({ ...said(text), isError: true });
const listed = (lines: string[]): string => lines.map((line) => `- ${line}`).join("\n");

const FULL = "This Tafel server cannot store more drafts at the moment. Nothing was stored. Try again later.";
const FAILED = "Something went wrong on the Tafel server. Try again in a moment.";
const MISSING = "This draft has expired or never existed. Create a new one with create_draft.";
const BAD_LINK = "link must be the whole link that create_draft returned, up to its last character.";

type Options = { address: string; drafts: DraftStore; examples: Examples; version: string };

/** The tools, as an MCP server that does not know how it is reached. */
function tools({ address, drafts, examples, version }: Options): McpServer {
  const stored = (verb: string, ref: DraftRef, warnings: string[]): ToolResult => {
    const until = new Date(Date.now() + DRAFT_LIFETIME_MS).toISOString().slice(0, 16).replace("T", " ");
    const found = warnings.length > 0 ? `\n\nPlease check these, and repair with change_draft what was not meant that way:\n${listed(warnings)}` : "";
    return said(
      `The board is ${verb}: ${address}${draftHash(ref)}\n\n` +
        `Give the person this link. It works until ${until} UTC, 24 hours after the last change. ` +
        "It is only for the person you are working for: to invite others, they open the board and press Share in Tafel, which makes another link for the participants. " +
        `After opening, the board stays in their browser.${found}`,
    );
  };

  async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (name === "read_guide") return said(examples.guide);
    if (name === "list_examples") {
      return said(listed(examples.list.map(({ id, name: title, shows, languages }) => `${id} (${languages.join(", ")}): “${title}”, ${shows}`)));
    }
    if (name === "read_example") {
      const board = examples.read(String(args.id), String(args.language ?? "en"));
      return board ? said(JSON.stringify(board)) : refused("There is no such example. Call list_examples for the ids.");
    }
    if (name === "create_draft") {
      const result = checkBoard(args.name, args.items);
      if ("errors" in result) return refused(`Nothing was stored. Correct this and call create_draft again:\n${listed(result.errors)}`);
      const ref = await drafts.create(result.board);
      if (ref === "full") return refused(FULL);
      console.log("An assistant created a draft");
      return stored("ready", ref, result.warnings);
    }
    const ref = typeof args.link === "string" ? parseDraftLink(args.link) : undefined;
    if (!ref) return refused(BAD_LINK);
    if (name === "read_draft") {
      const draft = await drafts.read(ref);
      return draft ? said(JSON.stringify({ name: draft.name, items: draft.items })) : refused(MISSING);
    }
    const { name: title, add, update, remove } = args as Changes;
    const result = await drafts.change(ref, { name: title, add, update, remove });
    if (result === "missing") return refused(MISSING);
    if (result === "full") return refused(FULL);
    if ("errors" in result) return refused(`Nothing was changed. Correct this and call change_draft again:\n${listed(result.errors)}`);
    return stored("changed", ref, result.warnings);
  }

  return {
    info: { name: "tafel", version },
    instructions: INSTRUCTIONS,
    tools: TOOLS,
    call: (name, args) =>
      call(name, args).catch((error: NodeJS.ErrnoException) => {
        console.error(`An assistant's call of ${name} failed: ${error.code ?? error.name}`);
        return refused(FAILED);
      }),
  };
}

const originOf = (address: string | undefined): string | undefined => (address !== undefined && URL.canParse(address) ? new URL(address).origin : undefined);

/** The request's body, or the status that says why it was not read. */
async function readBody(request: IncomingMessage): Promise<string | 408 | 413> {
  const chunks: Buffer[] = [];
  let size = 0;
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    request.destroy();
  }, BODY_TIMEOUT_MS);
  try {
    for await (const chunk of request as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_RECEIVED_BYTES) return 413;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    }
    return size > MAX_BODY_BYTES ? 413 : Buffer.concat(chunks).toString("utf8");
  } catch (error) {
    if (late || request.destroyed) return 408;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function parsed(text: string): { message: unknown } | undefined {
  try {
    return { message: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

/**
 * Answers requests to `/mcp`. Any domain may lead to it, but browsers are refused unless they come from `address`, so
 * no other website can have one send requests. `client` is the address a request came from: one address cannot take
 * all the requests that may run at once, e.g. by sending bodies slowly.
 */
export function mcpEndpoint(options: Options): (request: IncomingMessage, response: ServerResponse, client: string) => Promise<void> {
  const server = tools(options);
  const allowed = originOf(options.address);
  let running = 0;
  const runningFrom = new Map<string, number>();

  async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const send = (status: number, body?: object, headers: Record<string, string> = {}): void => {
      response.writeHead(status, { "cache-control": "no-store", "x-content-type-options": "nosniff", ...(body ? { "content-type": "application/json" } : {}), ...headers });
      response.end(body && JSON.stringify(body));
    };
    const { origin } = request.headers;
    if (origin !== undefined && originOf(origin) !== allowed) return send(403);
    if (request.method !== "POST") return send(405, undefined, { allow: "POST" });
    const body = await readBody(request);
    if (body === 413) return send(413, failure(413, INVALID_REQUEST, TOO_LARGE).body, { connection: "close" });
    if (body === 408) return send(408, undefined, { connection: "close" });
    const content = parsed(body);
    const { status, body: result } = content ? await answer(content.message, request.headers, server) : failure(400, PARSE_ERROR, "The body is not JSON");
    send(status, result);
  }

  return async (request, response, client) => {
    const own = runningFrom.get(client) ?? 0;
    if (running >= MAX_RUNNING || own >= MAX_RUNNING_PER_ADDRESS) return void response.writeHead(503, { "retry-after": "5", connection: "close" }).end();
    running++;
    runningFrom.set(client, own + 1);
    response.once("close", () => {
      running--;
      const left = (runningFrom.get(client) ?? 1) - 1;
      if (left > 0) runningFrom.set(client, left);
      else runningFrom.delete(client);
    });
    await respond(request, response);
  };
}
