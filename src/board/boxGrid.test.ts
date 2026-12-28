import { expect, it } from "vitest";
import { BoxGrid } from "./boxGrid";
import { intersects, type Box } from "./model";

it("finds every box that touches an area, however large either is", () => {
  let state = 9;
  const random = (max: number): number => ((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296) * max;
  const box = (size: number): Box => ({ x: random(6000) - 3000, y: random(6000) - 3000, w: random(size), h: random(size) });
  const boxes = Array.from({ length: 400 }, (_, i) => box(i % 20 === 0 ? 5000 : 200));
  const grid = new BoxGrid(boxes);
  for (let i = 0; i < 200; i++) {
    const area = box(i % 10 === 0 ? 6000 : 300);
    const near = new Set(grid.near(area));
    for (const candidate of boxes) if (intersects(candidate, area)) expect(near.has(candidate)).toBe(true);
  }
  expect([...grid.near({ x: 0, y: 0, w: 10, h: 10 })].length).toBeLessThan(60);
});
