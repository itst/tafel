/** @vitest-environment happy-dom */
import { expect, it } from "vitest";
import { createBoxItem, type ConnectorItem, type Item } from "./model";
import { Renderer } from "./render";
import type { Store } from "./store";

const rect = (id: string, x: number, y: number): Item => ({ ...createBoxItem("rect", { x, y, w: 100, h: 100 }), id });
const connector = (id: string, from: string, to: string): ConnectorItem => ({ id, kind: "connector", from, to, color: "#000000" });
const boxes = [rect("left", 0, 300), rect("right", 600, 300), rect("top", 300, 0), rect("bottom", 300, 600)];
const [across, down] = [connector("across", "left", "right"), connector("down", "top", "bottom")];

function setup() {
  const renderer = new Renderer(document.createElement("div"));
  const draw = (items: Item[]): void =>
    renderer.render({ items, view: { x: 0, y: 0, zoom: 1 }, selection: new Set<string>(), peers: [], concealed: new Set<string>(), covered: new Set<string>(), hiddenFrames: new Set<string>() } as unknown as Store, {});
  const jumps = (id: string): boolean => renderer.svg.querySelector(`[data-id="${id}"] .connector-line`)!.getAttribute("d")!.includes("A");
  return { renderer, draw, jumps };
}

it("draws the jump of the upper connector, follows its z-order and drops it when the crossing goes", () => {
  const { draw, jumps } = setup();
  draw([...boxes, across, down]);
  expect([jumps("across"), jumps("down")]).toEqual([false, true]);
  draw([...boxes, down, across]);
  expect([jumps("across"), jumps("down")]).toEqual([true, false]);
  draw([rect("left", 0, 900), rect("right", 600, 900), boxes[2], boxes[3], down, across]);
  expect([jumps("across"), jumps("down")]).toEqual([false, false]);
  draw([...boxes, down, across]);
  draw([...boxes, across]);
  expect(jumps("across")).toBe(false);
});

it("exports jumps", () => {
  const { renderer, draw } = setup();
  draw([...boxes, across, down]);
  expect(renderer.exportSvg({ x: 0, y: 0, w: 700, h: 700 })).toContain("A6 6 0 0 1");
});
