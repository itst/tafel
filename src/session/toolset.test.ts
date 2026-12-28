import { describe, expect, it } from "vitest";
import { TOOLSETS, parseToolset, toolAllowed, toolsetName } from "./toolset";

describe("toolAllowed", () => {
  it("allows everything without a toolset or for someone not guided", () => {
    expect(toolAllowed("pen", undefined, true)).toBe(true);
    expect(toolAllowed("pen", new Set(["sticky"]), false)).toBe(true);
  });

  it("allows select and the listed tools to a guided person", () => {
    const notes = parseToolset(["sticky"]);
    expect(toolAllowed("select", notes, true)).toBe(true);
    expect(toolAllowed("sticky", notes, true)).toBe(true);
    expect(toolAllowed("pen", notes, true)).toBe(false);
  });

  it("allows every shape when one shape is listed", () => {
    const shapes = parseToolset(["rect"]);
    expect(toolAllowed("ellipse", shapes, true)).toBe(true);
    expect(toolAllowed("star", shapes, true)).toBe(true);
    expect(toolAllowed("sticky", shapes, true)).toBe(false);
  });
});

describe("parseToolset", () => {
  it("reads garbage as all tools", () => {
    expect(parseToolset("sticky")).toBeUndefined();
    expect(parseToolset(["sticky", "rocket"])).toBeUndefined();
    expect(parseToolset(undefined)).toBeUndefined();
    expect(parseToolset([7])).toBeUndefined();
  });

  it("keeps a list of known tools", () => {
    expect(parseToolset(["sticky", "text", "connector"])).toEqual(new Set(["sticky", "text", "connector"]));
  });
});

describe("toolsetName", () => {
  it("names the preset a toolset matches, and calls anything else custom", () => {
    expect(toolsetName(undefined)).toBe("all");
    expect(toolsetName(parseToolset([...TOOLSETS.notes!]))).toBe("notes");
    expect(toolsetName(parseToolset(["connector", "sticky", "text"]))).toBe("notesAndArrows");
    expect(toolsetName(parseToolset(["pen"]))).toBeUndefined();
  });
});
