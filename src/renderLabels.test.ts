/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createBoxItem, type ConnectorItem, type Item } from "./model";
import { Renderer } from "./render";
import type { Store } from "./store";

beforeEach(() => {
  // happy-dom has no layout, so every label gets this size
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
});
afterEach(() => vi.restoreAllMocks());

const rect = (id: string, x: number, y: number): Item => ({ ...createBoxItem("rect", { x, y, w: 100, h: 100 }), id });
const from = rect("from", 0, 0);
const to = rect("to", 0, 500);
const connector: ConnectorItem = { id: "line", kind: "connector", from: "from", to: "to", color: "#000000", label: "Label" };

function setup() {
  const renderer = new Renderer(document.createElement("div"));
  const draw = (items: Item[]): void =>
    renderer.render({ items, view: { x: 0, y: 0, zoom: 1 }, selection: new Set<string>(), peers: [] } as unknown as Store, {});
  const labelY = (): number => {
    const box = renderer.svg.querySelector(".connector-label-box")!;
    return Number(box.getAttribute("y")) + Number(box.getAttribute("height")) / 2;
  };
  return { renderer, draw, labelY };
}

it("moves a label when an item is put on it and back when the item leaves", () => {
  const { draw, labelY } = setup();
  draw([from, to, connector]);
  expect(labelY()).toBe(300);
  draw([from, to, connector, rect("card", 60, 240)]);
  expect(labelY()).toBe(354);
  draw([from, to, connector, rect("card", 900, 240)]);
  expect(labelY()).toBe(300);
});

it("places a label that is being typed, without replacing its element", () => {
  const { renderer, draw, labelY } = setup();
  const { label: _none, ...empty } = connector;
  draw([from, to, empty, rect("card", 60, 240)]);
  const label = renderer.labelOf("line")!;
  renderer.editingId = "line";
  label.textContent = "New";
  renderer.fitLabel("line");
  expect(labelY()).toBe(354);
  draw([from, to, { ...empty, color: "#ff0000" }, rect("card", 60, 240)]);
  expect(renderer.labelOf("line")).toBe(label);
  expect(labelY()).toBe(354);
});
