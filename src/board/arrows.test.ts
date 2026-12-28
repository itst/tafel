import { describe, expect, it } from "vitest";
import { arrowHeads, drawnLine } from "./arrows";
import { createBoxItem, type BoxItem, type ConnectorEnds, type Point, type ShapeItem, type ShapeKind } from "./model";
import { outlineEndpoints } from "../connectors/route";

const shape = (kind: ShapeKind, more: Partial<ShapeItem> = {}): ShapeItem => ({ ...(createBoxItem(kind, { x: 400, y: 0, w: 160, h: 120 }) as ShapeItem), lineWidth: 40, ...more });
const start = (x: number, y: number): BoxItem => createBoxItem("sticky", { x: x - 10, y: y - 10, w: 20, h: 20 });
const tipOf = (points: Point[], to: BoxItem, ends: ConnectorEnds = "end"): Point => drawnLine(points, ends, start(0, 0), to).at(-1)!;
/** How much further from `to` the arrow along `points` ends than the outline itself. */
const gap = (points: Point[], to: BoxItem): number => {
  const [tip, end] = [tipOf(points, to), points.at(-1)!];
  return Math.hypot(tip.x - end.x, tip.y - end.y);
};

describe("drawnLine", () => {
  it("ends half an outline's width before a side it meets head-on", () => {
    expect(tipOf([{ x: 0, y: 60 }, { x: 400, y: 60 }], shape("rect"))).toEqual({ x: 380, y: 60 });
  });

  it("ends as far from a side it meets at an angle, measured square to that side", () => {
    expect(tipOf([{ x: 100, y: -250 }, { x: 400, y: 50 }], shape("rect")).x).toBeCloseTo(380);
    const turned = shape("rect", { x: 400, y: 0, w: 120, h: 120, angle: 30 });
    const [, end] = outlineEndpoints(start(0, 60), turned);
    expect(gap([{ x: 0, y: 60 }, end], turned)).toBeCloseTo(20 / Math.cos(Math.PI / 6));
  });

  it("clears the pointed corner of a diamond, where the outline reaches furthest", () => {
    expect(gap([{ x: 0, y: 60 }, { x: 400, y: 60 }], shape("diamond"))).toBeCloseTo(20 / Math.sin(Math.atan2(60, 80)));
  });

  it("leaves no gap at the rounded corner of a rectangle", () => {
    const corner = gap([{ x: 300, y: -100 }, { x: 400, y: 0 }], shape("rect"));
    expect(corner).toBeCloseTo(30 - Math.hypot(10, 10), 0);
  });

  it.each(["ellipse", "cloud", "triangle", "chevron", "speech", "star"] as const)("ends outside the outline of a %s from every side, straight or turned", (kind) => {
    for (const angle of [undefined, 20, 45, 200]) {
      for (let degrees = 0; degrees < 360; degrees += 10) {
        const to = shape(kind, angle === undefined ? {} : { angle });
        const from = start(480 + 600 * Math.cos((degrees * Math.PI) / 180), 60 + 600 * Math.sin((degrees * Math.PI) / 180));
        const points = outlineEndpoints(from, to);
        const distance = gap(points, to);
        expect(distance).toBeGreaterThan(19.5);
        expect(distance).toBeLessThanOrEqual(4 * 20 + 100);
      }
    }
  });

  it("leaves the usual outline, lines without an arrowhead and items without an outline alone", () => {
    const points = [{ x: 0, y: 60 }, { x: 400, y: 60 }];
    for (const to of [shape("rect", { lineWidth: 1.5 }), shape("rect", { lineWidth: 0 }), start(410, 60)]) expect(drawnLine(points, "end", start(0, 60), to)).toBe(points);
    expect(drawnLine(points, "none", start(0, 60), shape("rect"))).toBe(points);
    expect(drawnLine(points, "end", shape("rect"), start(0, 60))).toBe(points);
  });

  it("takes at most half of the last stretch", () => {
    expect(tipOf([{ x: 0, y: 0 }, { x: 370, y: 60 }, { x: 400, y: 60 }], shape("rect"))).toEqual({ x: 385, y: 60 });
  });
});

describe("arrowHeads", () => {
  const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  it("draws one at the end, one at both ends, or none", () => {
    expect(arrowHeads(points, "end")).toBe("M100 0L86 7L86 -7Z");
    expect(arrowHeads(points, "both")).toMatch(/^M100 0L.*ZM0 0L.*Z$/);
    expect(arrowHeads(points, "none")).toBe("");
  });
  it("shrinks on a stretch shorter than itself", () => {
    expect(arrowHeads([{ x: 0, y: 0 }, { x: 7, y: 0 }], "end")).toBe("M7 0L0 3.5L0 -3.5Z");
  });
});
