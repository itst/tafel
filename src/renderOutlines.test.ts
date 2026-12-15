/** @vitest-environment happy-dom */
import { expect, it } from "vitest";
import { createBoxItem, type ConnectorItem, type Item, type ShapeItem } from "./model";
import { Renderer } from "./render";
import type { Store } from "./store";

const rect = (id: string, x: number, y = 0): ShapeItem => ({ ...(createBoxItem("rect", { x, y, w: 100, h: 60 }) as ShapeItem), id });
const connector: ConnectorItem = { id: "c", kind: "connector", from: "a", to: "b", color: "#000000" };
const [a, b] = [rect("a", 0), rect("b", 300)];

function drawn(...items: Item[]): (part: string) => string {
  const renderer = new Renderer(document.createElement("div"));
  renderer.render({ items, view: { x: 0, y: 0, zoom: 1 }, selection: new Set<string>(), peers: [], concealed: new Set<string>(), covered: new Set<string>(), hiddenFrames: new Set<string>() } as unknown as Store, {});
  return (part) => renderer.svg.querySelector(`[data-id="c"] .${part}`)!.getAttribute("d")!;
}

it("ends arrows at the outer edge of a thick outline", () => {
  const path = drawn(a, { ...b, lineWidth: 6 }, connector);
  expect(path("connector-arrows")).toMatch(/^M297 30L/);
  expect(path("connector-line")).toBe("M100 30L297 30");
});

it("leaves arrows as they are at the usual outline, at none and at a line's end without arrowhead", () => {
  for (const item of [b, { ...b, lineWidth: 0 }]) expect(drawn(a, item, connector)("connector-arrows")).toMatch(/^M300 30L/);
  expect(drawn({ ...a, lineWidth: 6 }, b, connector)("connector-line")).toBe("M100 30L300 30");
  expect(drawn(a, { ...b, lineWidth: 6 }, { ...connector, ends: "none" })("connector-line")).toBe("M100 30L300 30");
});

it("does so at both ends, on routed lines and on those with a jump", () => {
  const thick = [{ ...a, lineWidth: 6 }, { ...b, lineWidth: 6 }];
  expect(drawn(...thick, { ...connector, ends: "both" })("connector-line")).toBe("M103 30L297 30");
  expect(drawn(...thick, { ...connector, route: "angled" })("connector-line")).toMatch(/L297 30$/);
  const across: Item[] = [rect("up", 150, -200), rect("down", 150, 200), { ...connector, id: "d", from: "up", to: "down" }];
  const crossed = drawn(...thick, ...across, { ...connector, ends: "both" })("connector-line");
  expect(crossed).toMatch(/^M103 30L194 30A.*L297 30$/);
});
