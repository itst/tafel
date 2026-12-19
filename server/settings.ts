import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { MAX_MESSAGE_BYTES, MAX_NOTICE, webAddress } from "../shared/protocol.ts";

/** Longest `CREATE_TOKEN`, in characters, so that a hello carrying it fits what a connection may send before login. */
export const MAX_CREATE_TOKEN = 256;
const MIN_ADMIN_TOKEN = 20;
const TOKEN_NAME = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_PORT = 65535;

/** What whoever runs the relay has set, checked: every part of the relay gets it handed in and reads no variable itself. */
export type Settings = {
  port: number;
  host: string;
  /** Where the encrypted boards are stored. */
  dataDir: string;
  /** The folder with the page the relay serves. */
  distDir: string;
  /** How many reverse proxies in front of the relay add to `X-Forwarded-For`; 0 ignores the header. */
  trustedProxies: number;
  /** Free space in `dataDir` below which the relay stores no more updates and creates no boards; 0 never checks. */
  minFreeBytes: number;
  /**
   * The most a board's log may hold, in bytes of its entries' data. A board in use is in memory, so this bounds what
   * one board can take there. Clients compact long before: a log grows to about the size of its snapshot, and a
   * snapshot fits one message.
   */
  maxRoomBytes: number;
  /**
   * The most the boards one address has open may hold together, in bytes of their logs; 0 sets no limit. Boards in use
   * are in memory, so without it one address could create board after board, fill each to `maxRoomBytes` and keep
   * them all open. An address is whoever shares it: an office behind one, or everyone when `trustedProxies` is wrong.
   */
  maxAddressBytes: number;
  /** Boards one address may create per hour while no create token is required; 0 sets no limit. */
  maxNewBoardsPerHour: number;
  /** How long a client that was answered `full` stays connected, so it can still send a compaction. */
  fullGraceMs: number;
  /** How often the relay pings its clients. */
  heartbeatMs: number;
  /** How much unsent data a client may have waiting on top of its welcome before it is disconnected. */
  maxBacklogBytes: number;
  /** How often the relay looks for inactive boards, expired trash and expired drafts. */
  pruneIntervalMs: number;
  /**
   * The tokens that allow creating a board, by name and hashed: `CREATE_TOKEN` as "default", and the `name:token`
   * entries of `CREATE_TOKENS`. Empty when anyone may create boards.
   */
  createTokens: Map<string, Buffer>;
  /** Days without changes after which a board is removed. */
  boardRetentionDays: number;
  /** Days a removed board stays in the trash before it is deleted for good; 0 deletes at once. */
  trashDays: number;
  /** Lets its holder list, delete and restore boards over `admin/`; unset, those paths do not exist. */
  adminToken?: string;
  /** A line from whoever runs this relay, shown to everyone on a shared board; empty for none. */
  notice: string;
  /** Where this relay's app lives now; those who open it at another host are told to take their boards there. */
  movedTo?: string;
  /** The privacy policy of whoever runs this relay; the app links to it. */
  privacyUrl?: string;
  /**
   * The address at which people open this Tafel, the start of every link the relay hands out. It cannot find it out
   * itself: behind a proxy it sees neither the path nor which of several domains boards should open at.
   */
  publicUrl?: string;
  /** Whether AI assistants may prepare boards over `/mcp` (Model Context Protocol); otherwise neither `/mcp` nor `drafts/` exists. */
  assistants: boolean;
  /** A folder with the fonts of whoever runs this relay, for the font menu. */
  fontsDir?: string;
};

type Env = Record<string, string | undefined>;

/**
 * The number set as `name`, or `fallback` when it is not set. Every number among the settings is read here: anything
 * but a whole number from `min` to `max` refuses to start, an empty value too, since `Number("")` is 0 and for most
 * limits 0 means none.
 */
function wholeNumber(env: Env, name: string, fallback: number, { min = 0, max = Number.MAX_SAFE_INTEGER, what = "" } = {}): number {
  const given = env[name];
  if (given === undefined) return fallback;
  const value = given.trim() === "" ? Number.NaN : Number(given);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be ${what || `a whole number of at least ${min}`}, got "${given}"`);
  }
  return value;
}

/** The web address set as `name`, if any; `example` shows in the refusal what one looks like. */
function address(env: Env, name: string, example: string, what = "a full address"): string | undefined {
  const given = env[name];
  const found = webAddress(given);
  if (given && !found) throw new Error(`${name} must be ${what} such as ${example}, got "${given}"`);
  return found;
}

/** The create tokens by name. Messages name entries by position and name, never by token. */
function createTokens(single: string | undefined, list: string | undefined): Map<string, Buffer> {
  if (single !== undefined && single.trim() === "") {
    throw new Error("CREATE_TOKEN is set but empty, which would let anyone create boards. Give it a value, or remove it to allow that on purpose");
  }
  if (single !== undefined && single.length > MAX_CREATE_TOKEN) {
    throw new Error(`CREATE_TOKEN must be at most ${MAX_CREATE_TOKEN} characters, got ${single.length}`);
  }
  const tokens = new Map<string, Buffer>();
  const add = (name: string, token: string): void => {
    if (tokens.has(name)) throw new Error(`CREATE_TOKENS names "${name}" twice${name === "default" ? ' ("default" is CREATE_TOKEN)' : ""}`);
    tokens.set(name, createHash("sha256").update(token).digest());
  };
  if (single) add("default", single);
  const entries = list?.trim() ? list.split(",") : [];
  entries.forEach((entry, index) => {
    const colon = entry.indexOf(":");
    const name = entry.slice(0, Math.max(0, colon)).trim();
    const token = entry.slice(colon + 1).trim();
    if (colon < 0 || !TOKEN_NAME.test(name) || token.length < 1 || token.length > MAX_CREATE_TOKEN) {
      throw new Error(
        `CREATE_TOKENS entry ${index + 1} must be name:token, the name of letters, digits, "_" or "-" (at most 32) and the token of 1 to ${MAX_CREATE_TOKEN} characters`,
      );
    }
    add(name, token);
  });
  return tokens;
}

/**
 * Reads and checks every setting from `env`; throws, naming the setting, for one the relay cannot run with. `distDir`
 * is the folder with the page unless `DIST_DIR` names another.
 */
export function readSettings(env: Env, distDir: string): Settings {
  const adminToken = env.ADMIN_TOKEN;
  if (adminToken !== undefined && adminToken.length < MIN_ADMIN_TOKEN) {
    throw new Error(`ADMIN_TOKEN must be at least ${MIN_ADMIN_TOKEN} characters, got ${adminToken.length}`);
  }
  const notice = (env.NOTICE ?? "").trim();
  if (notice.length > MAX_NOTICE) throw new Error(`NOTICE must be at most ${MAX_NOTICE} characters, got ${notice.length}`);
  const publicUrl = webAddress(env.PUBLIC_URL)?.replace(/[?#].*$/, "").replace(/\/*$/, "/");
  if (env.PUBLIC_URL !== undefined && !publicUrl) {
    throw new Error(`PUBLIC_URL must be the full address at which people open Tafel, such as https://example.org/tafel/, got "${env.PUBLIC_URL}"`);
  }
  const mcp = env.MCP ?? "off";
  if (mcp !== "on" && mcp !== "off") throw new Error(`MCP must be "on" or "off", got "${mcp}"`);
  if (mcp === "on" && !publicUrl) {
    throw new Error("MCP=on needs PUBLIC_URL, the address at which people open Tafel, such as https://example.org/tafel/, for the links to the boards");
  }
  return {
    port: wholeNumber(env, "PORT", 8787, { max: MAX_PORT, what: `a port from 0 to ${MAX_PORT}` }),
    host: env.HOST ?? "127.0.0.1",
    dataDir: resolve(env.DATA_DIR ?? "data"),
    distDir: resolve(env.DIST_DIR ?? distDir),
    trustedProxies: wholeNumber(env, "TRUST_PROXY", 0, { what: "the number of reverse proxies" }),
    minFreeBytes: wholeNumber(env, "MIN_FREE_BYTES", 1024 ** 3),
    maxRoomBytes: wholeNumber(env, "MAX_ROOM_BYTES", 4 * MAX_MESSAGE_BYTES, { min: 1 }),
    maxAddressBytes: wholeNumber(env, "MAX_ADDRESS_BYTES", 2 * 1024 ** 3),
    maxNewBoardsPerHour: wholeNumber(env, "MAX_NEW_BOARDS_PER_HOUR", 30),
    fullGraceMs: wholeNumber(env, "FULL_GRACE_MS", 5000),
    heartbeatMs: wholeNumber(env, "HEARTBEAT_MS", 30_000, { min: 1 }),
    maxBacklogBytes: wholeNumber(env, "MAX_BACKLOG_BYTES", 2 * MAX_MESSAGE_BYTES),
    pruneIntervalMs: wholeNumber(env, "PRUNE_INTERVAL_MS", 60 * 60 * 1000, { min: 1 }),
    createTokens: createTokens(env.CREATE_TOKEN, env.CREATE_TOKENS),
    boardRetentionDays: wholeNumber(env, "MAX_AGE_DAYS", 7, { min: 1, what: "a whole number of days, at least 1" }),
    trashDays: wholeNumber(env, "TRASH_DAYS", 7, { what: "a whole number of days" }),
    ...(adminToken === undefined ? {} : { adminToken }),
    notice,
    movedTo: address(env, "MOVED_TO", "https://example.org/app/"),
    privacyUrl: address(env, "PRIVACY_URL", "https://example.org/privacy.html"),
    publicUrl,
    assistants: mcp === "on",
    ...(env.FONTS_DIR ? { fontsDir: resolve(env.FONTS_DIR) } : {}),
  };
}
