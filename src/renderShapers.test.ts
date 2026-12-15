/** @vitest-environment happy-dom */
import { expect, it } from "vitest";
import { createBoxItem, type ConnectorItem, type Item } from "./model";
import { Renderer } from "./render";
import type { Store } from "./store";

const rect = (id: string, x: number, y: number, w = 100, h = 60): Item => ({ ...createBoxItem("rect", { x, y, w, h }), id });
const connector = (id: string, to: string): ConnectorItem => ({ id, kind: "connector", from: "a", to, color: "#000000", route: "angled" });
const items = [rect("a", 0, 0), rect("wall", 200, -40, 60, 140), rect("b", 400, 0), rect("c", 0, 400), connector("1", "b"), connector("2", "c")];

it("outlines what shaped the route of a single selected connector, except items hidden from this person", () => {
  const renderer = new Renderer(document.createElement("div"));
  const outlined = (selection: string[], drawn = items, concealed: string[] = []): (string | null)[] => {
    renderer.render({ items: drawn, view: { x: 0, y: 0, zoom: 1 }, selection: new Set(selection), peers: [], concealed: new Set(concealed), covered: new Set<string>(), hiddenFrames: new Set<string>() } as unknown as Store, {});
    return [...renderer.svg.querySelectorAll(".route-shaper")].map((el) => el.getAttribute("x"));
  };
  expect(outlined([])).toEqual([]);
  expect(outlined(["1"])).toEqual(["200"]);
  expect(outlined(["2"])).toEqual([]);
  expect(outlined(["wall"])).toEqual([]);
  expect(outlined(["1", "2"])).toEqual([]);
  expect(outlined(["1"], items, ["wall"])).toEqual([]);
  expect(outlined(["1"], items.map((item) => (item.id === "wall" ? rect("wall", 220, -40, 60, 140) : item)))).toEqual(["220"]);
  expect(outlined(["1"], items.map((item) => (item.id === "wall" ? rect("wall", 200, 1000) : item)))).toEqual([]);
});
