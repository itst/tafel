import { describe, expect, it } from "vitest";
import { parseMessage } from "../server/messages";

const parsed = (message: unknown): unknown => parseMessage(JSON.stringify(message));

describe("messages from clients", () => {
  const hello = { t: "hello", board: "b", verifier: "v", client: 7, create: true, token: "secret" };

  it.each([
    hello,
    { t: "update", data: "x" },
    { t: "awareness", data: "x" },
    { t: "compact", upTo: 2, data: "x" },
    { t: "delete" },
    { t: "flush", id: "f" },
  ])("takes $t as it is", (message) => {
    expect(parsed(message)).toEqual(message);
  });

  it.each([
    ["no JSON", "{"],
    ["no object", "3"],
    ["null", "null"],
    ["no type", "{}"],
    ["a type that is no text", '{"t":1}'],
  ])("refuses %s", (_, text) => {
    expect(parseMessage(text)).toBeUndefined();
  });

  it.each([
    { ...hello, board: 1 },
    { ...hello, verifier: null },
    { ...hello, client: "7" },
    { t: "update" },
    { t: "update", data: { surprise: 1 } },
    { t: "awareness", data: ["x"] },
    { t: "compact", upTo: "2", data: "x" },
    { t: "compact", upTo: 2 },
    { t: "flush", id: 5 },
  ])("refuses a field that is missing or of another type: %j", (message) => {
    expect(parsed(message)).toBeUndefined();
  });

  it("creates a board only when asked with true, and takes only text as a token", () => {
    expect(parsed({ ...hello, create: "yes", token: 5 })).toEqual({ ...hello, create: false, token: undefined });
  });

  it("drops fields it does not know", () => {
    expect(parsed({ t: "delete", board: "b" })).toEqual({ t: "delete" });
  });

  it("tells a type of a newer page from a malformed message", () => {
    expect(parsed({ t: "wave", data: 1 })).toEqual({ t: "unknown" });
  });
});
