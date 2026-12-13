import { describe, expect, it } from "vitest";
import { currentFrame, firstFrame, frameItems, frameOutline, frameTitle, sameFrames } from "./frameIndex";
import { createBoxItem, type FrameItem, type Item } from "./model";

const frame = (id: string, x: number, y: number, w: number, h: number, text = ""): FrameItem => ({
  ...(createBoxItem("frame", { x, y, w, h }) as FrameItem),
  id,
  text,
});
const ids = (items: Item[]) => frameOutline(items).map((entry) => entry.id);
const depths = (items: Item[]) => frameOutline(items).map((entry) => entry.depth);

describe("firstFrame", () => {
  it("is the first frame in reading order, whatever the z-order", () => {
    expect(firstFrame([frame("b", 600, 0, 560, 380), frame("a", 0, 0, 560, 380)])?.id).toBe("a");
  });

  it("is the first frame inside a frame that wraps the others, so nobody arrives on the whole board", () => {
    const items = [frame("all", -50, -50, 1400, 600), frame("b", 600, 0, 560, 380), frame("a", 0, 0, 560, 380)];
    expect(firstFrame(items)?.id).toBe("a");
  });

  it("is nothing on a board without frames", () => {
    expect(firstFrame([createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 })])).toBeUndefined();
  });
});

describe("frameOutline", () => {
  it("orders the template grid by rows then columns", () => {
    const items = [
      frame("d", 600, 600, 560, 380),
      frame("b", 600, 0, 560, 380),
      frame("c", 0, 600, 560, 380),
      frame("a", 0, 0, 560, 380),
    ];
    expect(ids(items)).toEqual(["a", "b", "c", "d"]);
    expect(depths(items)).toEqual([0, 0, 0, 0]);
  });

  it("treats slightly misaligned tops as one row", () => {
    expect(ids([frame("a", 0, 12, 560, 380), frame("b", 600, 0, 560, 380)])).toEqual(["a", "b"]);
  });

  it("keeps a tall frame in the row of its neighbours", () => {
    const items = [frame("c", 600, 600, 560, 380), frame("b", 600, 0, 560, 380), frame("a", 0, 0, 560, 1200)];
    expect(ids(items)).toEqual(["a", "b", "c"]);
  });

  it("nests a frame under the smallest frame containing it", () => {
    const items = [
      frame("inner", 200, 200, 300, 300),
      frame("other", 1200, 100, 300, 300),
      frame("mid", 100, 100, 1000, 1000),
      frame("outer", 0, 0, 2000, 2000),
    ];
    expect(ids(items)).toEqual(["outer", "mid", "inner", "other"]);
    expect(depths(items)).toEqual([0, 1, 2, 1]);
  });

  it("lists identical frames as siblings", () => {
    const items = [frame("a", 0, 0, 500, 500), frame("b", 0, 0, 500, 500)];
    expect(ids(items)).toEqual(["a", "b"]);
    expect(depths(items)).toEqual([0, 0]);
  });

  it("does not nest overlapping frames", () => {
    expect(depths([frame("a", 0, 0, 500, 500), frame("b", 300, 300, 500, 500)])).toEqual([0, 0]);
  });

  it("ignores items that are not frames", () => {
    const items: Item[] = [
      frame("a", 0, 0, 500, 500),
      { ...createBoxItem("sticky", { x: 10, y: 10, w: 100, h: 100 }), id: "s" },
    ];
    expect(ids(items)).toEqual(["a"]);
  });

  it("carries the title and color of each frame", () => {
    const f = { ...frame("a", 0, 0, 500, 500, "  Ideas "), color: "#ffcc80" };
    expect(frameOutline([f])).toEqual([{ id: "a", title: "Ideas", color: "#ffcc80", depth: 0 }]);
  });
});

describe("frameTitle", () => {
  it("names an untitled frame", () => {
    expect(frameTitle(frame("a", 0, 0, 10, 10, "  \n "))).toBe("Frame");
  });

  it("collapses whitespace into one line", () => {
    expect(frameTitle(frame("a", 0, 0, 10, 10, "Step 1\n  ·  Ideas"))).toBe("Step 1 · Ideas");
  });
});

describe("currentFrame", () => {
  it("returns undefined when no frame is visible", () => {
    expect(currentFrame([frame("a", 0, 0, 100, 100)], { x: 500, y: 500, w: 100, h: 100 })).toBeUndefined();
  });

  it("picks the frame covering most of the view", () => {
    const items = [frame("a", 0, 0, 560, 380), frame("b", 600, 0, 560, 380)];
    expect(currentFrame(items, { x: 400, y: 0, w: 600, h: 400 })).toBe("b");
  });

  it("prefers an inner frame that fills enough of the view", () => {
    const items = [frame("outer", 0, 0, 2000, 2000), frame("inner", 100, 100, 600, 600)];
    expect(currentFrame(items, { x: 100, y: 100, w: 800, h: 800 })).toBe("inner");
  });

  it("keeps the outer frame when inner frames are small in view", () => {
    const items = [frame("outer", 0, 0, 2000, 2000), frame("inner", 100, 100, 200, 200)];
    expect(currentFrame(items, { x: 0, y: 0, w: 1000, h: 1000 })).toBe("outer");
  });

  it("returns undefined for an empty view", () => {
    expect(currentFrame([frame("a", 0, 0, 100, 100)], { x: 0, y: 0, w: 0, h: 0 })).toBeUndefined();
  });
});

describe("sameFrames", () => {
  const a = frame("a", 0, 0, 100, 100);
  const b = frame("b", 200, 0, 100, 100);

  it("is true when the same frame objects appear in the same order", () => {
    expect(sameFrames([a, b], [a, b])).toBe(true);
  });

  it("is false when a frame changed, was added or was reordered", () => {
    expect(sameFrames([a, b], [a, { ...b, text: "x" }])).toBe(false);
    expect(sameFrames([a], [a, b])).toBe(false);
    expect(sameFrames([a, b], [b, a])).toBe(false);
  });
});

describe("frameItems", () => {
  it("keeps only frames, in z-order", () => {
    const sticky: Item = { ...createBoxItem("sticky", { x: 0, y: 0, w: 10, h: 10 }), id: "s" };
    const a = frame("a", 0, 0, 100, 100);
    const b = frame("b", 0, 0, 100, 100);
    expect(frameItems([b, sticky, a])).toEqual([b, a]);
  });
});
