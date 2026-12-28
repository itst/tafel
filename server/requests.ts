import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { BOARD_ID, parseVersion, type ServedFont, type Version } from "../shared/protocol.ts";
import type { DraftStore } from "./draftStore.ts";
import type { Fonts } from "./fonts.ts";
import type { Limits } from "./limits.ts";
import type { Rooms } from "./rooms.ts";
import type { Settings } from "./settings.ts";

const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/favicon.svg": { file: "favicon.svg", type: "image/svg+xml" },
  "/favicon.png": { file: "favicon.png", type: "image/png" },
  "/favicon.ico": { file: "favicon.png", type: "image/png" },
  "/apple-touch-icon.png": { file: "apple-touch-icon.png", type: "image/png" },
  "/icon-192.png": { file: "icon-192.png", type: "image/png" },
  "/icon-512.png": { file: "icon-512.png", type: "image/png" },
  "/manifest.webmanifest": { file: "manifest.webmanifest", type: "application/manifest+json" },
};
/** Not where clients look up how to sign in, which may end in `/mcp` too: a 404 there tells them that nobody has to. */
const MCP_PATH = /^(?!.*\/\.well-known\/).*\/mcp\/?$/;
const DRAFT_PATH = /\/drafts\/([^/]+)$/;
const FONT_PATH = /\/fonts\/([^/]+)$/;
const ADMIN_PATH = /\/admin\/boards(?:\/([^/]+)(\/restore)?)?$/;

export const BASE_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-write=(self)",
};
const ADMIN_HEADERS = { ...BASE_HEADERS, "cache-control": "no-store" };

/** What AI assistants reach while the relay is open to them: their drafts, and the answer to a request at `/mcp`. */
export type Assistants = {
  drafts: DraftStore;
  respond(request: IncomingMessage, response: ServerResponse, client: string): Promise<void>;
};

type Served = { rooms: Rooms; limits: Limits; fonts: Fonts; handwriting?: ServedFont; assistants?: Assistants };

/** The live build id and deploy label from `version.json` in `distDir`, read per request since client-only deploys do not restart. */
export async function liveVersion(distDir: string): Promise<Version> {
  try {
    return parseVersion(JSON.parse(await readFile(join(distDir, "version.json"), "utf8")));
  } catch {
    return {};
  }
}

export function isSameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

/** The path of a request as the log may show it: without its query, and without what follows `drafts/`, a draft's id. */
export function loggedPath(url = "/"): string {
  if (!URL.canParse(url, "http://localhost")) return "an address that is none";
  return new URL(url, "http://localhost").pathname.replace(/\/drafts\/.*$/, "/drafts/…");
}

const safeHost = (request: IncomingMessage): string => (request.headers.host ?? "").replace(/[^a-z0-9.:[\]-]/gi, "");

/** Strict CSP: only the app's own inline scripts (by hash), images from the app or data URLs, sockets to this host. */
function contentSecurityPolicy(html: string, host: string, servesFonts: boolean): string {
  const scriptHashes = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)].map(
    ([, body]) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`,
  );
  return [
    "default-src 'none'",
    `script-src ${scriptHashes.join(" ")}`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data: blob:",
    ...(servesFonts ? ["font-src 'self'"] : []),
    `connect-src 'self' wss://${host} ws://${host}`,
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types 'none'",
  ].join("; ");
}

/** Names this state of the page. Its policy counts too, since a browser that keeps the page keeps the policy sent with it. */
const etagOf = (html: string, policy: string): string => `"${createHash("sha256").update(policy).update("\n").update(html).digest("base64url")}"`;

/** Whether the browser already has what `etag` names. A proxy that compresses marks the ETag it passes on as weak (`W/`). */
function alreadyHas(request: IncomingMessage, etag: string): boolean {
  const known = (request.headers["if-none-match"] ?? "").split(",").map((tag) => tag.trim().replace(/^W\//, ""));
  return known.includes(etag) || known.includes("*");
}

/** What the relay answers over HTTP: the page and its files, `/config`, drafts, `/mcp` and the operator's `admin/boards`. */
export function requestHandler(
  { distDir, createTokens, boardRetentionDays, notice, movedTo, privacyUrl, adminToken }: Settings,
  { rooms, limits, fonts, handwriting, assistants }: Served,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  const appFile = join(distDir, "index.html");

  function isAdmin(request: IncomingMessage): boolean {
    const given = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
    const digest = (text: string): Buffer => createHash("sha256").update(text).digest();
    return timingSafeEqual(digest(adminToken ?? ""), digest(given));
  }

  /**
   * The operator's calls: list boards, remove one, restore one. Wrong tokens are limited by address like wrong board
   * passwords, but counted apart from them.
   */
  async function respondToAdmin(request: IncomingMessage, response: ServerResponse, id: string | undefined, restore: boolean): Promise<void> {
    const address = limits.addressOf(request);
    const answer = (status: number, body?: unknown): void => {
      response.writeHead(status, body === undefined ? ADMIN_HEADERS : { ...ADMIN_HEADERS, "content-type": "application/json" });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    };
    if (limits.adminLimited(address)) return answer(429);
    if (!isAdmin(request)) {
      limits.wrongAdminToken(address);
      return answer(401);
    }
    const { method } = request;
    if (id === undefined) return method === "GET" ? answer(200, { boards: await rooms.list() }) : answer(404);
    if (!BOARD_ID.test(id)) return answer(404);
    if (restore) return answer(method === "POST" && (await rooms.restore(id)) ? 204 : 404);
    return answer(method === "DELETE" && (await rooms.remove(id)) ? 204 : 404);
  }

  return async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const asset = Object.entries(STATIC_FILES).find(([suffix]) => path.endsWith(suffix))?.[1];
    const reading = request.method === "GET" || request.method === "HEAD";
    if (reading && asset) {
      response.writeHead(200, { ...BASE_HEADERS, "content-type": asset.type, "cache-control": "public, max-age=86400" });
      response.end(await readFile(join(distDir, asset.file)));
      return;
    }
    const font = fonts.files.get(FONT_PATH.exec(path)?.[1] ?? "");
    if (reading && font) {
      const data = await readFile(font.path);
      response.writeHead(200, { ...BASE_HEADERS, "content-type": font.type, "cache-control": "public, max-age=31536000, immutable" });
      response.end(data);
      return;
    }
    if (reading && path.endsWith("/config")) {
      response.writeHead(200, { ...BASE_HEADERS, "content-type": "application/json", "cache-control": "no-cache" });
      response.end(
        JSON.stringify({
          createTokenRequired: createTokens.size > 0,
          boardRetentionDays,
          ...(notice ? { notice } : {}),
          ...(movedTo && new URL(movedTo).host !== safeHost(request).toLowerCase() ? { movedTo } : {}),
          ...(privacyUrl ? { privacyUrl } : {}),
          ...(fonts.offered.length > 0 ? { fonts: fonts.offered } : {}),
          ...(handwriting ? { handwriting } : {}),
          ...(await liveVersion(distDir)),
        }),
      );
      return;
    }
    if (assistants && MCP_PATH.test(path)) return assistants.respond(request, response, limits.addressOf(request));
    const draft = assistants && DRAFT_PATH.exec(path);
    if (reading && draft) {
      const sealed = await assistants?.drafts.sealed(draft[1]);
      response.writeHead(sealed ? 200 : 404, { ...BASE_HEADERS, "cache-control": "no-store", ...(sealed ? { "content-type": "application/octet-stream" } : {}) });
      response.end(sealed);
      return;
    }
    const admin = adminToken === undefined ? null : ADMIN_PATH.exec(path);
    if (admin) return respondToAdmin(request, response, admin[1], admin[2] !== undefined);
    if (!reading || !(path.endsWith("/") || path.endsWith("/index.html"))) {
      response.writeHead(404, BASE_HEADERS).end();
      return;
    }
    const html = await readFile(appFile, "utf8");
    const policy = contentSecurityPolicy(html, safeHost(request), fonts.files.size > 0);
    const etag = etagOf(html, policy);
    const headers = { ...BASE_HEADERS, "cache-control": "no-cache", "content-security-policy": policy, etag };
    if (alreadyHas(request, etag)) {
      response.writeHead(304, headers).end();
      return;
    }
    response.writeHead(200, { ...headers, "content-type": "text/html; charset=utf-8" });
    response.end(html);
  };
}
