import { describe, expect, it } from "vitest";
import { directoryUrl } from "./appPath";

describe("directoryUrl", () => {
  it("adds the slash to a folder path without one", () => {
    expect(directoryUrl("https://example.org/app")).toBe("https://example.org/app/");
  });

  it("keeps the query and the board link", () => {
    expect(directoryUrl("https://example.org/app?x=1#board=abc")).toBe("https://example.org/app/?x=1#board=abc");
  });

  it("leaves paths that already end in a slash alone", () => {
    expect(directoryUrl("https://example.org/")).toBeUndefined();
    expect(directoryUrl("https://example.org/app/#board=abc")).toBeUndefined();
  });

  it("leaves file names alone", () => {
    expect(directoryUrl("https://example.org/app/index.html")).toBeUndefined();
  });

  it("leaves pages opened from disk alone", () => {
    expect(directoryUrl("file:///Users/me/tafel/dist/index.html")).toBeUndefined();
    expect(directoryUrl("file:///Users/me/tafel/dist")).toBeUndefined();
  });
});
