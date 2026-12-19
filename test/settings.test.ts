import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_BYTES } from "../shared/protocol.ts";
import { readSettings } from "../server/settings.ts";

const read = (env: Record<string, string> = {}) => readSettings(env, "/srv/tafel");

describe("the relay's settings", () => {
  it("has a value for everything when nothing is set", () => {
    expect(read()).toMatchObject({
      port: 8787,
      host: "127.0.0.1",
      distDir: "/srv/tafel",
      trustedProxies: 0,
      minFreeBytes: 1024 ** 3,
      maxRoomBytes: 4 * MAX_MESSAGE_BYTES,
      maxAddressBytes: 2 * 1024 ** 3,
      maxNewBoardsPerHour: 30,
      fullGraceMs: 5000,
      heartbeatMs: 30_000,
      maxBacklogBytes: 2 * MAX_MESSAGE_BYTES,
      pruneIntervalMs: 60 * 60 * 1000,
      boardRetentionDays: 7,
      trashDays: 7,
      notice: "",
      assistants: false,
    });
    expect(read().createTokens.size).toBe(0);
    expect(read()).not.toHaveProperty("adminToken");
  });

  it("takes what is set", () => {
    const settings = read({ PORT: "0", TRUST_PROXY: "2", MIN_FREE_BYTES: "0", HEARTBEAT_MS: "250", DIST_DIR: "/elsewhere", NOTICE: "  For internal use  " });
    expect(settings).toMatchObject({ port: 0, trustedProxies: 2, minFreeBytes: 0, heartbeatMs: 250, distDir: "/elsewhere", notice: "For internal use" });
  });

  const NUMBERS = [
    "PORT",
    "TRUST_PROXY",
    "MIN_FREE_BYTES",
    "MAX_ROOM_BYTES",
    "MAX_ADDRESS_BYTES",
    "MAX_NEW_BOARDS_PER_HOUR",
    "FULL_GRACE_MS",
    "HEARTBEAT_MS",
    "MAX_BACKLOG_BYTES",
    "PRUNE_INTERVAL_MS",
    "MAX_AGE_DAYS",
    "TRASH_DAYS",
  ];

  it.each(NUMBERS)("refuses %s when it is no whole number, negative or empty, and names it", (name) => {
    for (const value of ["many", "1.5", "-1", "", " ", "Infinity"]) {
      expect(() => read({ [name]: value }), `${name}=${JSON.stringify(value)}`).toThrow(`${name} must be`);
    }
  });

  it.each(["MAX_ROOM_BYTES", "HEARTBEAT_MS", "PRUNE_INTERVAL_MS", "MAX_AGE_DAYS"])("refuses 0 for %s, which cannot be none", (name) => {
    expect(() => read({ [name]: "0" })).toThrow(`${name} must be`);
  });

  it("refuses a port no computer has", () => {
    expect(() => read({ PORT: "65536" })).toThrow("PORT must be a port from 0 to 65535");
  });

  it("hashes create tokens by name and never keeps one as written", () => {
    const { createTokens } = read({ CREATE_TOKEN: "first-secret", CREATE_TOKENS: "anna:second-secret, team-b:third-secret" });
    expect([...createTokens.keys()]).toEqual(["default", "anna", "team-b"]);
    expect(JSON.stringify([...createTokens.values()].map(String))).not.toContain("secret");
  });

  it("gives PUBLIC_URL its closing slash and drops what follows the path", () => {
    expect(read({ PUBLIC_URL: "https://example.org/tafel?x=1#y" }).publicUrl).toBe("https://example.org/tafel/");
    expect(read({ PUBLIC_URL: "https://example.org/tafel/", MCP: "on" }).assistants).toBe(true);
  });

  it("refuses to open to assistants without the address for their links", () => {
    expect(() => read({ MCP: "on" })).toThrow("MCP=on needs PUBLIC_URL");
  });
});
