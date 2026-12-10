import { describe, expect, it } from "vitest";
import { createBoxItem, type BoxItem } from "./model";
import { withFrameContents } from "./ops";

const box = (kind: "sticky" | "frame", id: string, x: number, y: number, w: number, h: number): BoxItem => ({
  ...createBoxItem(kind, { x, y, w, h }),
  id,
});

describe("withFrameContents", () => {
  it("does not include locked items inside the frame", () => {
    const items = [box("frame", "f", 0, 0, 300, 300), box("sticky", "n", 10, 10, 50, 50), { ...box("sticky", "l", 100, 10, 50, 50), locked: true as const }];
    expect(withFrameContents(items, new Set(["f"]))).toEqual(new Set(["f", "n"]));
  });
});
