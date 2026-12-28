import { describe, expect, it } from "vitest";
import { createBoxItem, type BoxItem, type ConnectorRoute, type Item } from "../board/model";
import { connectorLanes, NO_LANE, routeShapers } from "./route";

const rect = (id: string, x: number, y: number, w = 100, h = 100): BoxItem => ({ ...createBoxItem("rect", { x, y, w, h }), id });
const [from, to] = [rect("from", 0, 0), rect("to", 600, 0)];
const distant = rect("distant", 3000, 3000);
const shapers = (others: BoxItem[], route: ConnectorRoute = "angled", target = to): string[] =>
  routeShapers(route, from, target, [from, target, ...others]).map((item) => item.id).sort();

describe("routeShapers", () => {
  it("names nothing when nothing is in the way, also with items nearby", () => {
    expect(shapers([rect("near", 300, 120), distant])).toEqual([]);
  });

  it("names the item the route goes around, not those beside it", () => {
    expect(shapers([rect("wall", 300, -20, 60, 150), rect("near", 300, 400), distant])).toEqual(["wall"]);
  });

  it("names every item that stands in the way one after another", () => {
    expect(shapers([rect("one", 200, -20, 60, 150), rect("two", 400, -300, 60, 450), distant])).toEqual(["one", "two"]);
  });

  it("names an item also when another one behind it would block as well", () => {
    expect(shapers([rect("one", 250, -20, 60, 150), rect("two", 350, -20, 60, 150)])).toContain("one");
  });

  it("names a text whose wide box blocks far beyond its words", () => {
    const note = rect("note", 800, 100, 160, 160);
    const store = rect("store", 780, -315, 158, 165);
    const title = { ...createBoxItem("text", { x: 0, y: -150, w: 1200, h: 50 }, "Welcome to Tafel"), id: "title" } as BoxItem;
    expect(routeShapers("rounded", note, store, [title, note, store, distant])).toEqual([title]);
  });

  it("names nothing for connectors that avoid nothing", () => {
    const wall = rect("wall", 300, -20, 60, 150);
    expect(shapers([wall], "straight")).toEqual([]);
    expect(shapers([rect("wall", 120, -20, 60, 150)], "angled", from)).toEqual([]);
    expect(shapers([rect("inner wall", 20, 2)], "angled", rect("around", -50, -50, 900, 400))).toEqual([]);
  });

  it("explains the shared route of parallel connectors", () => {
    const connector = (id: string): Item => ({ id, kind: "connector", from: "from", to: "to", color: "#000000", route: "angled" });
    const items = [from, to, rect("wall", 300, -20, 60, 150), connector("1"), connector("2")];
    const lane = connectorLanes(items).get("1")!;
    expect(lane).not.toEqual(NO_LANE);
    expect(routeShapers("angled", from, to, items, lane).map((item) => item.id)).toEqual(["wall"]);
  });
});
