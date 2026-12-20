/**
 * What the client (`src/`) and the relay (`server/server.ts`) must agree on: board ids, size limits, the messages
 * over `/sync` and the version fields of `/config`. Erasable TypeScript without DOM or Node APIs, so Node runs it as is.
 */

export const BOARD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const MAX_BOARD_ITEMS = 5000;
export const MAX_BOARD_BYTES = 50 * 1024 * 1024;

/**
 * The largest message the relay accepts: twice the board limit, so a snapshot of a full board (encrypted, then base64,
 * which adds a third) still fits with room for Yjs's own encoding. One update can't be larger than such a snapshot.
 */
export const MAX_MESSAGE_BYTES = 2 * MAX_BOARD_BYTES;

/**
 * The longest presence message the relay takes, in characters of its `data`; it closes a connection that sends more. A real one (name, color,
 * cursor, timer, sealed and base64-encoded) has a few hundred. The relay holds each client's last one in memory and
 * puts all of them into every welcome, outside the board's size limit.
 */
export const MAX_PRESENCE_BYTES = 16 * 1024;

/** One stored log entry: `data` is base64 of `iv || AES-GCM ciphertext` of a Yjs update. */
export type Entry = { seq: number; data: string };

export type ClientMessage =
  | { t: "hello"; board: string; verifier: string; client: number; create: boolean; token?: string }
  | { t: "update"; data: string }
  | { t: "awareness"; data: string }
  | { t: "compact"; upTo: number; data: string }
  /** Deletes the board from the relay for good; the requester receives `deleted` after removal succeeds. */
  | { t: "delete" }
  | { t: "flush"; id: string };

export type ServerMessage =
  | { t: "welcome"; entries: Entry[]; awareness: string[]; lastChange?: number }
  | { t: "update"; seq: number; data: string }
  | { t: "ack"; seq: number }
  | { t: "awareness"; data: string }
  | { t: "leave"; client: number }
  | { t: "denied" }
  | { t: "limited" }
  | { t: "missing" }
  | { t: "deleted" }
  | { t: "flushed"; id: string }
  /**
   * The relay has no room: answers a hello that would create a board, and an update that was not stored (the board's
   * log is at its limit, or the disk is nearly full). A compaction is still taken. The client keeps its changes and
   * tries again later.
   */
  | { t: "full" };

/** Longest notice an operator can set for the people using their relay, in characters. */
export const MAX_NOTICE = 300;

/** The deployed page: `build` is its build id, `label` names the deployed version (commit, branch, time). */
export type Version = { build?: string; label?: string };

const BUILD_ID = /^[0-9a-f]{12}$/;
const MAX_LABEL = 200;

export const isBuildId = (value: unknown): value is string => typeof value === "string" && BUILD_ID.test(value);

/** Keeps only the well-formed version fields of `value` (`dist/version.json`, or a `/config` answer). */
export function parseVersion(value: unknown): Version {
  if (typeof value !== "object" || value === null) return {};
  const { build, label } = value as Record<string, unknown>;
  const trimmed = typeof label === "string" ? label.trim().slice(0, MAX_LABEL) : "";
  return { ...(isBuildId(build) ? { build } : {}), ...(trimmed ? { label: trimmed } : {}) };
}

/** The fonts Tafel has without a relay, as the menu names them in lower case; a relay's font cannot have one of these names. */
export const BUILT_IN_FONTS = ["standard", "serif", "handwriting", "mono"] as const;
export const FONT_STYLES = ["regular", "bold", "italic", "bold-italic"] as const;
export type FontStyle = (typeof FONT_STYLES)[number];
/** A font the relay offers, with the file for each style as it is called under `fonts/`. */
export type ServedFont = { name: string; regular: string } & Partial<Record<FontStyle, string>>;
/** The family name of the handwriting font a relay brings along; pages without it use a handwriting font of the device. */
export const HANDWRITING = "Tafel Handwriting";
/** What a served font file is called: a hash of its content and its format. */
export const FONT_FILE = /^[0-9a-f]{16}\.(woff2|woff|ttf|otf)$/;

/** `value` as a full http(s) address, or undefined when it is anything else. */
export function webAddress(value: unknown): string | undefined {
  if (typeof value !== "string" || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
}
