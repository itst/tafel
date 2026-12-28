import { describe, expect, it } from "vitest";
import type { Point } from "../board/model";
import { addStrokePoint, dragThreshold, isDoubleTap, pinchView, shiftIntoBand } from "./touch";

describe("pinchView", () => {
  const view = { x: 100, y: 50, zoom: 1 };

  it("pans by the movement of the midpoint", () => {
    const from: [Point, Point] = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    const next = pinchView(view, from, [{ x: 30, y: 20 }, { x: 130, y: 20 }], 0.1, 4);
    expect(next).toEqual({ x: 130, y: 70, zoom: 1 });
  });

  it("zooms by the change in finger distance around the midpoint", () => {
    const from: [Point, Point] = [{ x: 150, y: 100 }, { x: 250, y: 100 }];
    const next = pinchView(view, from, [{ x: 100, y: 100 }, { x: 300, y: 100 }], 0.1, 4);
    expect(next.zoom).toBe(2);
    const world = { x: (200 - view.x) / view.zoom, y: (100 - view.y) / view.zoom };
    expect(world.x * next.zoom + next.x).toBeCloseTo(200);
    expect(world.y * next.zoom + next.y).toBeCloseTo(100);
  });

  it("keeps the zoom within its limits and the midpoint's world point under the fingers", () => {
    const from: [Point, Point] = [{ x: 190, y: 100 }, { x: 210, y: 100 }];
    const next = pinchView(view, from, [{ x: 0, y: 100 }, { x: 400, y: 100 }], 0.1, 4);
    expect(next.zoom).toBe(4);
    expect((200 - view.x) * next.zoom + next.x).toBeCloseTo(200);
  });

  it("only pans when the fingers started at the same point", () => {
    const next = pinchView(view, [{ x: 10, y: 10 }, { x: 10, y: 10 }], [{ x: 20, y: 10 }, { x: 40, y: 10 }], 0.1, 4);
    expect(next.zoom).toBe(1);
  });
});

describe("isDoubleTap", () => {
  const first = { time: 1000, x: 50, y: 50, pointerType: "touch" };

  it("accepts a second tap soon after and close by", () => {
    expect(isDoubleTap(first, { time: 1250, x: 60, y: 45, pointerType: "touch" })).toBe(true);
  });

  it("rejects a tap that is too late, too far or from another kind of pointer", () => {
    expect(isDoubleTap(first, { time: 1400, x: 50, y: 50, pointerType: "touch" })).toBe(false);
    expect(isDoubleTap(first, { time: 1100, x: 90, y: 50, pointerType: "touch" })).toBe(false);
    expect(isDoubleTap(first, { time: 1100, x: 50, y: 50, pointerType: "pen" })).toBe(false);
    expect(isDoubleTap(undefined, first)).toBe(false);
  });
});

describe("dragThreshold", () => {
  it("lets fingers wobble more than a mouse or pen before a press becomes a drag", () => {
    expect(dragThreshold("touch")).toBeGreaterThan(dragThreshold("mouse"));
    expect(dragThreshold("pen")).toBe(dragThreshold("mouse"));
  });
});

describe("shiftIntoBand", () => {
  it("leaves a span inside the band alone", () => {
    expect(shiftIntoBand(100, 200, 50, 400)).toBe(0);
  });

  it("moves a span below the band (e.g. under the on-screen keyboard) up", () => {
    expect(shiftIntoBand(500, 600, 50, 400)).toBe(-200);
  });

  it("moves a span above the band down", () => {
    expect(shiftIntoBand(20, 120, 50, 400)).toBe(30);
  });

  it("aligns a span taller than the band with its top", () => {
    expect(shiftIntoBand(100, 600, 50, 400)).toBe(-50);
  });
});

describe("addStrokePoint", () => {
  it("keeps the first point and every point at least minStep from the last kept one", () => {
    const points: Point[] = [];
    for (const x of [0, 0.3, 0.6, 1, 1.2, 2.5]) addStrokePoint(points, { x, y: 0 }, 1);
    expect(points.map((p) => p.x)).toEqual([0, 1, 2.5]);
  });
});
