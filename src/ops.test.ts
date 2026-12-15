import { describe, expect, it } from "vitest";
import { createBoxItem, type BoxItem } from "./model";
import { cloneItems, withFrameContents } from "./ops";

const box = (kind: "sticky" | "frame", id: string, x: number, y: number, w: number, h: number): BoxItem => ({
  ...createBoxItem(kind, { x, y, w, h }),
  id,
});

describe("withFrameContents", () => {
  it("does not include locked items inside the frame", () => {
    const items = [box("frame", "f", 0, 0, 300, 300), box("sticky", "n", 10, 10, 50, 50), { ...box("sticky", "l", 100, 10, 50, 50), locked: true as const }];
    expect(withFrameContents(items, new Set(["f"]))).toEqual(new Set(["f", "n"]));
  });

  it("includes a turned item only if its corners are inside too", () => {
    const note = box("sticky", "n", 5, 5, 100, 100);
    const frame = box("frame", "f", 0, 0, 300, 300);
    expect(withFrameContents([frame, note], new Set(["f"])).has("n")).toBe(true);
    expect(withFrameContents([frame, { ...note, angle: 45 }], new Set(["f"])).has("n")).toBe(false);
  });
});

describe("cloneItems", () => {
  it("keeps the angle", () => {
    expect(cloneItems([{ ...box("sticky", "n", 0, 0, 100, 100), angle: 30 }], 10, 10)[0]).toMatchObject({ x: 10, y: 10, angle: 30 });
  });
});
