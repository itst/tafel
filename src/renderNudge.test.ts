/** @vitest-environment happy-dom */
import { expect, it } from "vitest";
import { createBoxItem, type ConnectorItem, type Item } from "./model";
import { Renderer } from "./render";
import type { Store } from "./store";

const rect = (id: string, x: number, y: number): Item => ({ ...createBoxItem("rect", { x, y, w: 100, h: 60 }), id });
const connector = (id: string, from: string, to: string): ConnectorItem => ({ id, kind: "connector", from, to, color: "#000000", route: "angled" });
const boxes = [rect("a", 0, 200), rect("up", 400, 0), rect("down", 400, 400)];
const [up, down] = [connector("1", "a", "up"), connector("2", "a", "down")];

it("draws connectors that share a path apart, together with their hit areas, and back when one goes", () => {
  const renderer = new Renderer(document.createElement("div"));
  const draw = (items: Item[]): void =>
    renderer.render({ items, view: { x: 0, y: 0, zoom: 1 }, selection: new Set<string>(), peers: [], concealed: new Set<string>(), covered: new Set<string>(), hiddenFrames: new Set<string>() } as unknown as Store, {});
  const path = (id: string, part: string): string => renderer.svg.querySelector(`[data-id="${id}"] .${part}`)!.getAttribute("d")!;
  draw([...boxes, up]);
  const alone = path("1", "connector-line");
  expect(alone).toMatch(/^M100 230/);
  draw([...boxes, up, down]);
  expect(path("1", "connector-line")).toMatch(/^M100 222/);
  expect(path("2", "connector-line")).toMatch(/^M100 238/);
  expect(path("1", "connector-hit")).toBe(path("1", "connector-line"));
  draw([...boxes, { ...up, color: "#ff0000" }, down]);
  expect(path("1", "connector-line")).toMatch(/^M100 222/);
  draw([...boxes, up]);
  expect(path("1", "connector-line")).toBe(alone);
});
