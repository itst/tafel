import { describe, expect, it } from "vitest";
import { createBoxItem, createConnector, intersects, type BoxItem, type Point } from "../board/model";
import { nudgeLines } from "./nudge";
import { outerBox, rotatePoint } from "../board/rotation";
import { connectorGeometry, NO_LANE, outlineEndpoints, outlineToward, routeShapers } from "./route";

const item = (kind: "sticky" | "ellipse" | "diamond" | "triangle", id: string, x: number, y: number, w: number, h: number, angle?: number): BoxItem => ({
  ...createBoxItem(kind, { x, y, w, h }),
  ...(angle === undefined ? {} : { angle }),
  id,
});
const b = item("sticky", "b", 400, 0, 100, 100);

/** How far `p` is from the border of `box` as it is turned. */
function offBorder(box: BoxItem, p: Point): number {
  const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const local = rotatePoint(p, middle, -(box.angle ?? 0));
  const [dx, dy] = [Math.abs(local.x - middle.x) - box.w / 2, Math.abs(local.y - middle.y) - box.h / 2];
  return Math.abs(Math.max(dx, dy));
}
const upright = (p: Point, q: Point): boolean => p.x === q.x || p.y === q.y;

describe("straight connectors at turned items", () => {
  it("end on the turned box", () => {
    const [start, end] = outlineEndpoints(item("sticky", "a", 0, 0, 100, 100, 45), b);
    expect([start.x, start.y]).toEqual([expect.closeTo(120.71, 2), expect.closeTo(50, 6)]);
    expect(end).toEqual({ x: 400, y: 50 });
  });

  it("end on turned ellipses, diamonds and triangles", () => {
    const far = { x: 1000, y: 50 };
    expect(outlineToward(item("ellipse", "a", 0, 0, 200, 100, 90), far).x).toBeCloseTo(150, 0);
    expect(outlineToward(item("diamond", "a", 0, 0, 200, 100, 90), far).x).toBeCloseTo(150, 6);
    expect(outlineToward(item("triangle", "a", 0, 0, 100, 100, 90), far).x).toBeCloseTo(100, 6);
  });
});

describe("routed connectors at turned items", () => {
  const turned = item("sticky", "a", 0, 0, 200, 60, 20);

  it("leave them upright, from their border", () => {
    for (const to of [b, item("sticky", "b", 60, 400, 100, 100), item("sticky", "b", -500, 30, 100, 100, 70)]) {
      const { points } = connectorGeometry("angled", turned, to, [turned, to]);
      expect(offBorder(turned, points[0])).toBeLessThan(0.01);
      expect(offBorder(to, points[points.length - 1])).toBeLessThan(0.01);
      for (const [i, p] of points.slice(1).entries()) expect(upright(p, points[i])).toBe(true);
    }
  });

  it("reach a thin turned item in every one of several parallel lanes", () => {
    for (const angle of [10, 30, 45, 120, 150, 200, 330]) {
      for (const thin of [item("sticky", "a", 0, 0, 300, 24, angle), item("sticky", "a", 0, 0, 24, 300, angle)]) {
        for (const to of [item("sticky", "b", 600, 40, 160, 160), item("sticky", "b", 40, 600, 160, 160), item("sticky", "b", -600, -300, 160, 160)]) {
          for (const offset of [-32, -16, 0, 16, 32]) {
            const { points } = connectorGeometry("angled", thin, to, [thin, to], { ...NO_LANE, offset, spread: 32 });
            expect(offBorder(thin, points[0])).toBeLessThan(0.01);
            for (const [i, p] of points.slice(1).entries()) expect(upright(p, points[i])).toBe(true);
          }
        }
      }
    }
  });

  it("reach a thin turned item after four lines that share a side are moved apart", () => {
    const bar = item("sticky", "a", 0, 0, 300, 40, 20);
    const targets = [-300, -100, 100, 300].map((y, i) => item("sticky", `t${i}`, 600, y, 100, 60));
    const boxes = [bar, ...targets];
    const lines = targets.map((to) => ({ id: to.id, points: connectorGeometry("angled", bar, to, boxes).points, from: bar, to, ends: "end" as const, routed: true }));
    const moved = nudgeLines(lines, boxes);
    expect(moved.some((points, i) => points !== lines[i].points)).toBe(true);
    for (const points of moved) expect(offBorder(bar, points[0])).toBeLessThan(0.01);
  });

  it("stay clear of the box around a turned item in the way", () => {
    const [from, to] = [item("sticky", "a", 0, 0, 100, 100), item("sticky", "b", 600, 0, 100, 100)];
    const bar = item("sticky", "bar", 250, 140, 200, 20, 90);
    const { points } = connectorGeometry("angled", from, to, [from, to, bar]);
    const outer = outerBox(bar);
    const room = { x: outer.x - 15, y: outer.y - 15, w: outer.w + 30, h: outer.h + 30 };
    const hits = points.slice(1).some((q, i) => {
      const p = points[i];
      return intersects({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) }, room);
    });
    expect(hits).toBe(false);
    expect(routeShapers("angled", from, to, [from, to, bar]).map(({ id }) => id)).toEqual(["bar"]);
  });

  it("loop from border to border on one item", () => {
    const { points } = connectorGeometry("straight", turned, turned, [turned]);
    expect(offBorder(turned, points[0])).toBeLessThan(0.01);
    expect(offBorder(turned, points[points.length - 1])).toBeLessThan(0.01);
  });

  it("reach the border of a turned item around the other one", () => {
    const area = item("ellipse", "area", -300, -300, 800, 700, 30);
    const { points } = connectorGeometry("angled", turned, area, [area, turned]);
    expect(outlineDistance(area, points[points.length - 1])).toBeLessThan(0.01);
  });

  it("still end on the border after lines that share a path are moved apart", () => {
    const [up, down] = [item("sticky", "up", 500, -300, 100, 60), item("sticky", "down", 500, 300, 100, 60)];
    const boxes = [turned, up, down];
    const lines = [up, down].map((to) => {
      const connector = createConnector("a", to.id, "angled");
      return { id: to.id, points: connectorGeometry("angled", turned, to, boxes).points, from: turned, to, ends: "end" as const, routed: true, connector };
    });
    const moved = nudgeLines(lines, boxes);
    expect(moved.some((points, i) => points !== lines[i].points)).toBe(true);
    for (const points of moved) expect(offBorder(turned, points[0])).toBeLessThan(0.01);
  });
});

/** How far `p` is from where a line from the middle of `box` through it leaves the outline. */
function outlineDistance(box: BoxItem, p: Point): number {
  const exit = outlineToward(box, p);
  return Math.hypot(exit.x - p.x, exit.y - p.y);
}
