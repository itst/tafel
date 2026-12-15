/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from "vitest";
import { createBoxItem, type BoxItem, type ConnectorItem, type Item } from "./model";
import { Renderer, voteBadges, type Overlay } from "./render";
import type { Store } from "./store";

const note = (id: string, x: number, y: number, w = 100, h = 80, angle?: number): BoxItem => ({
  ...createBoxItem("sticky", { x, y, w, h }, "Hello"),
  ...(angle === undefined ? {} : { angle }),
  id,
});

let renderer: Renderer;
beforeEach(() => {
  renderer = new Renderer(document.createElement("div"));
});

function draw(items: Item[], selected: string[] = [], overlay: Overlay = {}): void {
  const rest = { view: { x: 0, y: 0, zoom: 1 }, peers: [], concealed: new Set<string>(), covered: new Set<string>(), hiddenFrames: new Set<string>() };
  renderer.render({ items, selection: new Set(selected), ...rest } as unknown as Store, overlay);
}
const attribute = (selector: string, name: string): string | null | undefined => renderer.svg.querySelector(selector)?.getAttribute(name);

describe("turned items", () => {
  it("are turned around their middle, straight ones only moved", () => {
    draw([note("a", 10, 20, 100, 80, 45), note("b", 200, 20)]);
    expect(attribute('[data-id="a"]', "transform")).toBe("translate(10 20) rotate(45 50 40)");
    expect(attribute('[data-id="b"]', "transform")).toBe("translate(200 20)");
  });

  it("keep their angle in exports", () => {
    draw([note("a", 10, 20, 100, 80, 45)]);
    expect(renderer.exportSvg({ x: 0, y: 0, w: 200, h: 200 })).toContain("translate(10 20) rotate(45 50 40)");
  });

  it("keep the label element being edited when someone else turns them", () => {
    draw([note("a", 10, 20)]);
    const label = renderer.labelOf("a")!;
    renderer.editingId = "a";
    draw([note("a", 10, 20, 100, 80, 30)]);
    expect(renderer.labelOf("a")).toBe(label);
    expect(attribute('[data-id="a"]', "transform")).toBe("translate(10 20) rotate(30 50 40)");
  });

  it("make lines go around them when they turn into the way", () => {
    const line: ConnectorItem = { id: "c", kind: "connector", from: "a", to: "b", color: "#000000", route: "angled" };
    const ends = [note("a", 0, 0, 100, 80), note("b", 600, 0, 100, 80)];
    const bar = note("bar", 250, 110, 200, 20);
    draw([...ends, bar, line]);
    const straight = attribute('[data-id="c"] .connector-line', "d");
    draw([...ends, { ...bar, angle: 90 }, line]);
    expect(attribute('[data-id="c"] .connector-line', "d")).not.toBe(straight);
  });

  it("carry upright vote badges at the top right of the box around them", () => {
    expect(voteBadges([note("a", 0, 0, 200, 100, 90)], { round: "r", endedAt: 1, totals: { a: 2 } })).toEqual([{ id: "a", x: 150, y: -50, text: "2" }]);
  });
});

describe("the selection of turned items", () => {
  it("turns the selection box and the handles of one item with it", () => {
    draw([note("a", 10, 20, 100, 80, 45)], ["a"]);
    for (const selector of [".selection-box", '[data-handle="se"]']) expect(attribute(selector, "transform")).toBe("rotate(45 60 60)");
    expect(attribute('[data-handle="se"]', "x")).toBe("105");
  });

  it("puts straight handles around the boxes of several", () => {
    draw([note("a", 0, 0, 200, 100, 90), note("b", 300, 0)], ["a", "b"]);
    expect(attribute('[data-handle="nw"]', "transform")).toBeNull();
    expect([attribute(".selection-bounds", "x"), attribute(".selection-bounds", "y")]).toEqual(["50", "-50"]);
  });

  it("shows the resize pointer that fits the turned handle", () => {
    const cursors = (angle: number): (string | null | undefined)[] => {
      draw([note("a", 0, 0, 100, 80, angle)], ["a"]);
      return ["n", "ne", "e", "se"].map((handle) => attribute(`[data-handle="${handle}"]`, "data-cursor"));
    };
    expect(cursors(0)).toEqual(["ns", "nesw", "ew", "nwse"]);
    expect(cursors(45)).toEqual(["nesw", "ew", "nwse", "ns"]);
    expect(cursors(340)).toEqual(["ns", "nesw", "ew", "nwse"]);
  });
});

describe("the rotate handle", () => {
  const handle = (): Element | null => renderer.svg.querySelector('circle[data-handle="rotate"]');
  const frame: BoxItem = { ...createBoxItem("frame", { x: 0, y: 0, w: 300, h: 300 }), id: "f" };

  it("sits above the middle of the top side and turns with the item", () => {
    draw([note("a", 10, 100, 100, 80, 45)], ["a"]);
    expect([handle()!.getAttribute("cx"), handle()!.getAttribute("cy")]).toEqual(["60", "72"]);
    expect(handle()!.getAttribute("transform")).toBe("rotate(45 60 140)");
  });

  it("shows only for one item that can turn and is not locked", () => {
    const line: ConnectorItem = { id: "c", kind: "connector", from: "a", to: "b", color: "#000000" };
    const items = [frame, note("a", 0, 0), note("b", 300, 0), { ...note("l", 600, 0), locked: true as const }, line];
    for (const [selected, shown] of [[["a"], true], [["f"], false], [["l"], false], [["c"], false], [["a", "b"], false], [["a", "c"], false]] as const) {
      draw(items, [...selected]);
      expect(handle() !== null).toBe(shown);
    }
  });

  it("shows the angle while turning, and a guide only while it is snapped", () => {
    draw([note("a", 10, 100, 100, 80, 45)], ["a"], { turn: { id: "a", snapped: true } });
    expect(renderer.svg.querySelector(".turn-label")!.textContent).toBe("45°");
    expect(renderer.svg.querySelector(".guide")!.getAttribute("transform")).toBe("rotate(45 60 140)");
    draw([note("a", 10, 100)], ["a"], { turn: { id: "a", snapped: false } });
    expect(renderer.svg.querySelector(".turn-label")!.textContent).toBe("0°");
    expect(renderer.svg.querySelector(".guide")).toBeNull();
  });
});
