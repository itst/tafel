import { describe, expect, it } from "vitest";
import { AWAY_NOTICE_MS, awaySince, sharedAgainOnly, statusNotice } from "./syncStatus";

describe("statusNotice", () => {
  it("says nothing while the board is live or local", () => {
    expect(statusNotice("online", 0)).toBeUndefined();
    expect(statusNotice(undefined, 60_000)).toBeUndefined();
  });

  it("says nothing about a short interruption, and names a longer one", () => {
    expect(statusNotice("offline", AWAY_NOTICE_MS - 1)).toBeUndefined();
    expect(statusNotice("connecting", AWAY_NOTICE_MS - 1)).toBeUndefined();
    expect(statusNotice("offline", AWAY_NOTICE_MS)).toMatchObject({ shareAgain: false });
    expect(statusNotice("connecting", AWAY_NOTICE_MS)).toEqual(statusNotice("offline", AWAY_NOTICE_MS));
  });

  it("says at once that the board is gone from the server or its password no longer fits, and offers to share again", () => {
    expect(statusNotice("missing", 0)).toMatchObject({ shareAgain: true });
    expect(statusNotice("denied", 0)).toMatchObject({ shareAgain: true });
    expect(statusNotice("missing", 0)?.text).toContain("no longer on the server");
    expect(statusNotice("denied", 0)?.text).not.toEqual(statusNotice("missing", 0)?.text);
  });

  it("says at once that the server makes this network wait, or has no room", () => {
    expect(statusNotice("limited", 0)).toMatchObject({ shareAgain: false });
    expect(statusNotice("full", 0)).toMatchObject({ shareAgain: false });
    expect(statusNotice("full", 0)?.text).toContain("no room");
  });
});

describe("sharedAgainOnly", () => {
  it("holds for a board whose link is dead", () => {
    expect(sharedAgainOnly("missing")).toBe(true);
    expect(sharedAgainOnly("denied")).toBe(true);
    expect(sharedAgainOnly("offline")).toBe(false);
    expect(sharedAgainOnly("online")).toBe(false);
    expect(sharedAgainOnly(undefined)).toBe(false);
  });
});

describe("awaySince", () => {
  it("starts when the board stops being live and survives the retries in between", () => {
    const start = awaySince(undefined, "a", "offline", 1000);
    expect(start).toEqual({ board: "a", at: 1000 });
    expect(awaySince(start, "a", "connecting", 3000)).toBe(start);
    expect(awaySince(start, "a", "offline", 5000)).toBe(start);
  });

  it("ends when the board is live again or local, and starts anew on another board", () => {
    const start = { board: "a", at: 1000 };
    expect(awaySince(start, "a", "online", 2000)).toBeUndefined();
    expect(awaySince(start, "a", undefined, 2000)).toBeUndefined();
    expect(awaySince(start, "b", "offline", 2000)).toEqual({ board: "b", at: 2000 });
  });
});
