import { describe, expect, it } from "vitest";
import { createBoxItem, SHAPE_KINDS, type BoxItem, type ShapeKind } from "./model";
import { outlineEndpoints } from "../connectors/route";
import { cloudPath, gridStep, insidePolygon, polygonExit, SHAPE_ROWS, SHAPE_TITLES, shapeGeometry, starPoints } from "./shapes";

const numbers = (path: string): number[] => (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe("shapeGeometry", () => {
  it.each(SHAPE_KINDS)("%s stays inside its box and keeps its label inside too", (shape) => {
    const w = 200;
    const h = 120;
    const { path, detail, label, outline } = shapeGeometry(shape, w, h);
    const coordinates = numbers(`${path}${detail ?? ""}`);
    expect(Math.min(...coordinates)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...coordinates)).toBeLessThanOrEqual(w);
    expect(label.x).toBeGreaterThanOrEqual(0);
    expect(label.y).toBeGreaterThanOrEqual(0);
    expect(label.x + label.w).toBeLessThanOrEqual(w + 1e-9);
    expect(label.y + label.h).toBeLessThanOrEqual(h + 1e-9);
    expect(label.w * label.h).toBeGreaterThan(0);
    if (Array.isArray(outline)) {
      expect(insidePolygon(outline, { x: label.x + label.w / 2, y: label.y + label.h / 2 })).toBe(true);
      for (const p of outline) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-9);
        expect(p.y).toBeLessThanOrEqual(h + 1e-9);
      }
    }
  });

  it("keeps the old shapes' label areas", () => {
    expect(shapeGeometry("rect", 180, 110).label).toEqual({ x: 0, y: 0, w: 180, h: 110 });
    expect(shapeGeometry("diamond", 200, 100).label).toEqual({ x: 50, y: 25, w: 100, h: 50 });
  });

  it("gives every shape a tooltip and a place in exactly one picker row", () => {
    const listed = SHAPE_ROWS.flatMap((row) => row.shapes);
    expect([...listed].sort()).toEqual([...SHAPE_KINDS].sort());
    expect(listed).toEqual(SHAPE_KINDS);
    for (const shape of SHAPE_KINDS) expect(SHAPE_TITLES[shape]).toMatch(/\w+: /);
  });

  it("draws a cylinder with a near rim and its label between the rims", () => {
    const { detail, label } = shapeGeometry("cylinder", 140, 160);
    expect(detail).toMatch(/^M0 21A70 21 0 0 0 140 21$/);
    expect(label).toEqual({ x: 0, y: 42, w: 140, h: 160 - 63 });
  });

  it("draws a cloud as one closed path of bumps that reach every side", () => {
    const path = shapeGeometry("cloud", 220, 140).path;
    expect(path.match(/A/g)).toHaveLength(9);
    expect(path.endsWith("Z")).toBe(true);
    const icon = cloudPath(16, 11, 6, 0.2);
    expect(icon.match(/A/g)).toHaveLength(6);
    expect(Math.max(...numbers(icon))).toBeLessThanOrEqual(16);
  });

  it("stretches a star so its points touch all four sides", () => {
    const points = starPoints(100, 80);
    expect(Math.min(...points.map((p) => p.x))).toBeCloseTo(0);
    expect(Math.max(...points.map((p) => p.x))).toBeCloseTo(100);
    expect(Math.min(...points.map((p) => p.y))).toBeCloseTo(0);
    expect(Math.max(...points.map((p) => p.y))).toBeCloseTo(80);
  });

  it("rounds small rectangles no more than they allow", () => {
    expect(shapeGeometry("rect", 8, 4).path).toBe("M2 0H6A2 2 0 0 1 8 2V2A2 2 0 0 1 6 4H2A2 2 0 0 1 0 2V2A2 2 0 0 1 2 0Z");
  });
});

describe("polygons", () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];

  it("tells inside from outside", () => {
    expect(insidePolygon(square, { x: 5, y: 5 })).toBe(true);
    expect(insidePolygon(square, { x: 15, y: 5 })).toBe(false);
  });

  it("finds where a ray from inside leaves", () => {
    expect(polygonExit(square, { x: 5, y: 5 }, { x: 1, y: 0 })).toBeCloseTo(5);
    expect(polygonExit(square, { x: 5, y: 5 }, { x: 10, y: 10 })).toBeCloseTo(0.5);
    expect(polygonExit(square, { x: 5, y: 5 }, { x: 0, y: 0 })).toBeUndefined();
  });
});

describe("connectors on the new outlines", () => {
  const shape = (id: string, kind: ShapeKind, x: number, y: number, w = 200, h = 100): BoxItem => ({
    ...createBoxItem(kind, { x, y, w, h }),
    id,
  });

  it("ends a connector at a triangle's slanted side, not its box", () => {
    const triangle = shape("t", "triangle", 0, 0);
    const right = shape("r", "rect", 400, 0);
    const [start, end] = outlineEndpoints(triangle, right);
    expect(start.y).toBeCloseTo(50);
    expect(start.x).toBeCloseTo(150);
    expect(end).toEqual({ x: 400, y: 50 });
  });

  it("ends a connector at a chevron's tip and at its notch", () => {
    const chevron = shape("c", "chevron", 0, 0);
    const [tip] = outlineEndpoints(chevron, shape("r", "rect", 400, 0));
    expect(tip).toEqual({ x: 200, y: 50 });
    const [notch] = outlineEndpoints(chevron, shape("l", "rect", -400, 0));
    expect(notch.x).toBeCloseTo(50);
  });

  it("ends on a star's inner corner between two points", () => {
    const star = shape("s", "star", 0, 0, 200, 200);
    const [start] = outlineEndpoints(star, shape("below", "rect", 0, 600));
    expect(start.y).toBeLessThan(200);
    expect(start.y).toBeGreaterThan(100);
  });

  it("ends a cloud like an ellipse and a cylinder like a box", () => {
    const [cloud] = outlineEndpoints(shape("c", "cloud", 0, 0), shape("r", "rect", 400, 0));
    expect(cloud.x).toBeCloseTo(200);
    const [cylinder] = outlineEndpoints(shape("y", "cylinder", 0, 0), shape("r", "rect", 0, 400));
    expect(cylinder).toEqual({ x: 100, y: 100 });
  });
});

describe("gridStep", () => {
  it("moves through a 3 × 3 grid and stops at its edges", () => {
    expect(gridStep(0, "ArrowRight", 9, 3)).toBe(1);
    expect(gridStep(2, "ArrowRight", 9, 3)).toBe(2);
    expect(gridStep(3, "ArrowLeft", 9, 3)).toBe(3);
    expect(gridStep(1, "ArrowDown", 9, 3)).toBe(4);
    expect(gridStep(7, "ArrowDown", 9, 3)).toBe(7);
    expect(gridStep(1, "ArrowUp", 9, 3)).toBe(1);
    expect(gridStep(4, "Enter", 9, 3)).toBe(4);
  });
});
