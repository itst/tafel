import type { IncomingMessage } from "node:http";
import type { Settings } from "./settings.ts";

const MAX_FAILURES = 10;
/** Wrong board passwords one address may send in all, whatever boards they name, before it has to wait. */
const MAX_ADDRESS_FAILURES = 100;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

type Times = Map<string, number[]>;

/** What the relay counts per address: failed logins, new boards, and what the boards it has open hold in memory. */
export type Limits = {
  /**
   * The address a connection comes from. Each proxy appends the address it saw to `X-Forwarded-For`, so only the last
   * `trustedProxies` entries can be believed; whatever precedes them was sent by the client.
   */
  addressOf(request: IncomingMessage): string;
  /**
   * Whether logins from `address` to `board` have to wait: after wrong passwords for this board or across many boards,
   * and, only for a login that would create the board (`creating`), after wrong create tokens.
   */
  loginLimited(address: string, board: string, creating?: boolean): boolean;
  wrongPassword(address: string, board: string): void;
  /** Counts a login that asked for a board that is not there and may not be created by it. */
  wrongCreateToken(address: string): void;
  /** Whether `address` may create one more board now: always with a create token, else `maxNewBoardsPerHour`. */
  mayCreateMore(address: string): boolean;
  created(address: string): void;
  adminLimited(address: string): boolean;
  wrongAdminToken(address: string): void;
  /** Whether `address` may have `board` open while it holds `bytes`, going by what else the address has open. */
  hasRoomFor(address: string, board: string, bytes: number): boolean;
  /** Counts one more connection of `address` to `board`; `bytes` tells what the board holds, once known for sure. */
  hold(address: string, board: string, bytes?: () => number): void;
  release(address: string, board: string): void;
  /** Drops what is too old to count, so the maps do not grow with every address that ever failed. */
  forgetOld(): void;
};

/** IPv4 address, or the /64 prefix of an IPv6 address, since one IPv6 user usually controls a whole /64. */
export function rateLimitKey(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(":")) return address;
  const [head, tail = ""] = address.split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
}

const onBoard = (address: string, board: string): string => `${address} ${board}`;

export function openLimits({ trustedProxies, createTokens, maxNewBoardsPerHour, maxAddressBytes }: Settings): Limits {
  /**
   * Wrong board passwords by address and board, so one person's typos do not lock a whole room behind one address out
   * of other boards, and wrong create tokens by address alone (`createFailures`), which hold back only creating, so
   * that nobody's mistyped token keeps the others at that address out of their boards. Apart from them all wrong
   * passwords of an address (`addressFailures`, against trying many boards) and wrong admin tokens: an operator stays
   * in when a participant mistypes, and the other way round.
   */
  const failures: Times = new Map();
  const createFailures: Times = new Map();
  const addressFailures: Times = new Map();
  const adminFailures: Times = new Map();
  /** When which address created a board, while creating needs no token. */
  const creations: Times = new Map();
  /** What each address has open: per board, how many of its connections and how to tell what the board holds now. */
  const holdings = new Map<string, Map<string, { connections: number; bytes: () => number }>>();
  let warnedAboutProxy = false;

  const recent = (key: string, kind: Times, windowMs = FAILURE_WINDOW_MS): number[] => {
    const now = Date.now();
    return (kind.get(key) ?? []).filter((time) => now - time < windowMs);
  };
  const record = (key: string, kind: Times, windowMs = FAILURE_WINDOW_MS): void => {
    kind.set(key, [...recent(key, kind, windowMs), Date.now()]);
  };
  const tooManyFailures = (address: string, kind: Times): boolean => recent(address, kind).length >= MAX_FAILURES;

  /** The bytes the boards `address` has open hold together, leaving out `except`. */
  const heldBy = (address: string, except: string): number => {
    let bytes = 0;
    for (const [board, held] of holdings.get(address) ?? []) if (board !== except) bytes += held.bytes();
    return bytes;
  };

  return {
    addressOf(request) {
      const forwarded = request.headers["x-forwarded-for"];
      if (trustedProxies === 0 && forwarded !== undefined && !warnedAboutProxy) {
        warnedAboutProxy = true;
        console.warn(
          "Tafel: a request carries X-Forwarded-For, but TRUST_PROXY is 0. Behind a reverse proxy everyone then counts as one address for the login limits; set TRUST_PROXY to the number of proxies",
        );
      }
      const added = trustedProxies > 0 && typeof forwarded === "string" ? forwarded.split(",").at(-trustedProxies)?.trim() : undefined;
      return rateLimitKey(added || (request.socket.remoteAddress ?? "unknown"));
    },
    loginLimited: (address, board, creating = false) =>
      tooManyFailures(onBoard(address, board), failures) ||
      (creating && tooManyFailures(address, createFailures)) ||
      recent(address, addressFailures).length >= MAX_ADDRESS_FAILURES,
    wrongPassword(address, board) {
      record(onBoard(address, board), failures);
      record(address, addressFailures);
    },
    wrongCreateToken: (address) => record(address, createFailures),
    mayCreateMore(address) {
      if (createTokens.size > 0 || maxNewBoardsPerHour === 0) return true;
      return recent(address, creations, HOUR_MS).length < maxNewBoardsPerHour;
    },
    created: (address) => record(address, creations, HOUR_MS),
    adminLimited: (address) => tooManyFailures(address, adminFailures),
    wrongAdminToken: (address) => record(address, adminFailures),
    hasRoomFor: (address, board, bytes) => maxAddressBytes === 0 || heldBy(address, board) + bytes <= maxAddressBytes,
    hold(address, board, bytes) {
      const boards = holdings.get(address) ?? new Map<string, { connections: number; bytes: () => number }>();
      holdings.set(address, boards);
      const held = boards.get(board) ?? { connections: 0, bytes: () => 0 };
      boards.set(board, { connections: held.connections + 1, bytes: bytes ?? held.bytes });
    },
    release(address, board) {
      const boards = holdings.get(address);
      const held = boards?.get(board);
      if (!boards || !held) return;
      if (held.connections > 1) boards.set(board, { ...held, connections: held.connections - 1 });
      else boards.delete(board);
      if (boards.size === 0) holdings.delete(address);
    },
    forgetOld() {
      for (const [kind, windowMs] of [[failures, FAILURE_WINDOW_MS], [createFailures, FAILURE_WINDOW_MS], [addressFailures, FAILURE_WINDOW_MS], [adminFailures, FAILURE_WINDOW_MS], [creations, HOUR_MS]] as const) {
        for (const key of kind.keys()) {
          const kept = recent(key, kind, windowMs);
          if (kept.length === 0) kind.delete(key);
          else kind.set(key, kept);
        }
      }
    },
  };
}
