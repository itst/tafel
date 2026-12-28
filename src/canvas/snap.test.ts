import { describe, expect, it } from "vitest";
import { MIN_SIZE, type Box, type Point } from "../board/model";
import { rotatePoint } from "../board/rotation";
import { isCorner, RESIZE_HANDLES, resizeBox, resizeKeepingAspect, resizeTurned, snapBox, SnapTargets } from "./snap";

const box = { x: 100, y: 100, w: 200, h: 100 };

describe("resizeBox", () => {
  it("moves only the dragged edges", () => {
    expect(resizeBox(box, RESIZE_HANDLES.se, 50, 20)).toEqual({ x: 100, y: 100, w: 250, h: 120 });
    expect(resizeBox(box, RESIZE_HANDLES.nw, 50, 20)).toEqual({ x: 150, y: 120, w: 150, h: 80 });
    expect(resizeBox(box, RESIZE_HANDLES.e, 50, 20)).toEqual({ x: 100, y: 100, w: 250, h: 100 });
  });

  it("keeps the opposite edge in place and never goes below the minimum size", () => {
    expect(resizeBox(box, RESIZE_HANDLES.w, 500, 0)).toEqual({ x: 300 - MIN_SIZE, y: 100, w: MIN_SIZE, h: 100 });
    expect(resizeBox(box, RESIZE_HANDLES.s, 0, -500)).toEqual({ x: 100, y: 100, w: 200, h: MIN_SIZE });
  });
});

describe("resizeKeepingAspect", () => {
  it("keeps the aspect ratio and the opposite corner", () => {
    const { box: result } = resizeKeepingAspect(box, RESIZE_HANDLES.nw, -100, -10, new SnapTargets([]), 0);
    expect(result.w / result.h).toBeCloseTo(2);
    expect(result.x + result.w).toBeCloseTo(300);
    expect(result.y + result.h).toBeCloseTo(200);
    expect(result.w).toBeCloseTo(300);
  });

  it("follows whichever axis the pointer moved further", () => {
    const { box: result } = resizeKeepingAspect(box, RESIZE_HANDLES.se, 0, 100, new SnapTargets([]), 0);
    expect(result).toEqual({ x: 100, y: 100, w: 400, h: 200 });
  });

  it("snaps one edge to a nearby box and derives the other", () => {
    const target = { x: 403, y: 500, w: 50, h: 50 };
    const { box: result, guides } = resizeKeepingAspect(box, RESIZE_HANDLES.se, 100, 50, new SnapTargets([target]), 6);
    expect(result.x + result.w).toBeCloseTo(403);
    expect(result.w / result.h).toBeCloseTo(2);
    expect(guides.length).toBeGreaterThan(0);
  });

  it("does not shrink below the minimum size", () => {
    const { box: result } = resizeKeepingAspect(box, RESIZE_HANDLES.se, -1000, -1000, new SnapTargets([]), 0);
    expect(Math.min(result.w, result.h)).toBeCloseTo(MIN_SIZE);
  });
});

describe("isCorner", () => {
  it("is true only for corner handles", () => {
    expect(isCorner(RESIZE_HANDLES.ne)).toBe(true);
    expect(isCorner(RESIZE_HANDLES.n)).toBe(false);
  });
});

describe("resizeTurned", () => {
  const turned = { x: 0, y: 0, w: 200, h: 100, angle: 90 };

  it("follows the item's own sides and keeps the opposite side in place", () => {
    expect(resizeTurned(turned, RESIZE_HANDLES.e, 0, 50, false)).toEqual({ x: -25, y: 25, w: 250, h: 100 });
    expect(resizeTurned(turned, RESIZE_HANDLES.e, 70, 0, false)).toEqual({ x: 0, y: 0, w: 200, h: 100 });
  });

  it("keeps the opposite corner in place at any angle", () => {
    const item = { x: 10, y: 20, w: 200, h: 100, angle: 33 };
    const corner = (box: Box): Point => rotatePoint({ x: box.x, y: box.y }, { x: box.x + box.w / 2, y: box.y + box.h / 2 }, 33);
    for (const keepAspect of [false, true]) {
      const box = resizeTurned(item, RESIZE_HANDLES.se, 80, 90, keepAspect);
      expect(box.w).toBeGreaterThan(200);
      expect([corner(box).x, corner(box).y]).toEqual([expect.closeTo(corner(item).x), expect.closeTo(corner(item).y)]);
      if (keepAspect) expect(box.w / box.h).toBeCloseTo(2);
    }
  });

  it("gets no smaller than usual", () => {
    expect(resizeTurned(turned, RESIZE_HANDLES.e, 0, -900, false)).toMatchObject({ w: MIN_SIZE, h: 100 });
  });
});

describe("snapBox", () => {
  it("takes the nearest edge or center of any box within reach, and shows a guide there", () => {
    let state = 5;
    const pick = (n: number): number => Math.floor(((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296) * n);
    let snapped = 0;
    for (let round = 0; round < 200; round++) {
      const boxes: Box[] = Array.from({ length: 40 }, () => ({ x: pick(2000), y: pick(2000), w: 20 + pick(200), h: 20 + pick(200) }));
      const dragged = { x: pick(2000), y: pick(2000), w: 100, h: 80 };
      const right = dragged.x + dragged.w;
      const nearest = boxes.flatMap(({ x, w }) => [x, x + w / 2, x + w]).map((at) => at - right).reduce((best, by) => (Math.abs(by) < Math.abs(best) ? by : best));
      const { box: result, guides } = snapBox(dragged, new SnapTargets(boxes), 6, { x: "end" });
      const by = Math.abs(nearest) < 6 ? nearest : 0;
      expect(Math.abs(result.x + result.w - right)).toBe(Math.abs(by));
      if (by === 0) continue;
      snapped++;
      expect(guides.some(({ axis, at }) => axis === "x" && Math.abs(at - (result.x + result.w)) < 0.5)).toBe(true);
    }
    expect(snapped).toBeGreaterThan(50);
  });
});
