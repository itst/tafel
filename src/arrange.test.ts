import { describe, expect, it } from "vitest";
import { alignItems, arrangeGrid, distributeItems, makeSameSize, scaleItems, spreadInFrame } from "./arrange";
import { createBoxItem, type BoxItem, type IconItem, type ImageItem, type Item, type StickyItem } from "./model";
import { outerBox } from "./rotation";

const sticky = (id: string, x: number, y: number, w = 100, h = 100): BoxItem => ({
  ...createBoxItem("sticky", { x, y, w, h }),
  id,
});
const frame = (id: string, x: number, y: number, w: number, h: number): BoxItem => ({
  ...createBoxItem("frame", { x, y, w, h }),
  id,
});
const image = (id: string, x: number, y: number, w: number, h: number): ImageItem => ({
  id,
  kind: "image",
  x,
  y,
  w,
  h,
  src: "data:image/png;base64,",
});
const icon = (id: string, x: number, y: number, w: number, h: number): IconItem => ({
  ...{ id, kind: "icon", x, y, w, h, path: "M0 0h20v10z", evenOddPath: "" },
  ...{ vx: 0, vy: 0, vw: 20, vh: 10, color: "#000000" },
});
const PICTURES = [
  ["image", image],
  ["icon", icon],
] as const;
const get = (items: Item[], id: string): BoxItem => items.find((item) => item.id === id) as BoxItem;
const pos = (items: Item[], id: string): [number, number] => [get(items, id).x, get(items, id).y];
const box = (items: Item[], id: string) => {
  const { x, y, w, h } = get(items, id);
  return { x, y, w, h };
};
const size = (items: Item[], id: string): [number, number] => [get(items, id).w, get(items, id).h];

const grouped = (item: BoxItem, group: string): BoxItem => ({ ...item, group });

describe("groups as units", () => {
  const items = () => [grouped(sticky("a", 0, 0), "g"), grouped(sticky("b", 120, 0), "g"), sticky("c", 400, 300)];
  const all = new Set(["a", "b", "c"]);
  it("aligns a group as one block", () => {
    const out = alignItems(items(), all, "right");
    expect([pos(out, "a"), pos(out, "b"), pos(out, "c")]).toEqual([
      [280, 0],
      [400, 0],
      [400, 300],
    ]);
  });
  it("distributes a group as one block", () => {
    const out = distributeItems([...items(), sticky("d", 900, 0)], new Set([...all, "d"]), "x");
    expect(pos(out, "b")[0] - pos(out, "a")[0]).toBe(120);
  });
  it("places a group in one grid cell", () => {
    const column = [grouped(sticky("a", 0, 0), "g"), grouped(sticky("b", 20, 120), "g"), sticky("c", 400, 0), sticky("d", 400, 300)];
    const out = arrangeGrid(column, new Set(["a", "b", "c", "d"]));
    expect(["a", "b", "c", "d"].map((id) => pos(out, id))).toEqual([
      [0, 0],
      [20, 120],
      [140, 0],
      [0, 240],
    ]);
  });
  it("treats members of a partly selected group one by one", () => {
    const out = alignItems(items(), new Set(["a", "c"]), "top");
    expect(pos(out, "c")).toEqual([400, 0]);
    expect(pos(out, "b")).toEqual([120, 0]);
  });
});

describe("alignItems", () => {
  it("aligns left edges to the leftmost", () => {
    const out = alignItems([sticky("a", 0, 0), sticky("b", 50, 200)], new Set(["a", "b"]), "left");
    expect(pos(out, "b")).toEqual([0, 200]);
  });
  it("centres horizontally on the selection bounds", () => {
    const out = alignItems([sticky("a", 0, 0, 100), sticky("b", 0, 200, 300)], new Set(["a", "b"]), "center");
    expect(pos(out, "a")).toEqual([100, 0]);
  });
  it("moves a selected frame's contents with it, and a selected item inside it only once", () => {
    const items = [frame("f", 100, 0, 300, 300), sticky("n", 150, 50), sticky("o", 0, 400)];
    const out = alignItems(items, new Set(["f", "n", "o"]), "left");
    expect(pos(out, "f")).toEqual([0, 0]);
    expect(pos(out, "n")).toEqual([50, 50]);
  });
  it("ignores connectors and returns the same array below the minimum count", () => {
    const items: Item[] = [sticky("a", 0, 0), { id: "c", kind: "connector", from: "a", to: "a", color: "#000000" }];
    expect(alignItems(items, new Set(["a", "c"]), "left")).toBe(items);
  });
});

describe("locked items", () => {
  it("are left in place by align", () => {
    const items = [sticky("a", 0, 0), { ...sticky("b", 50, 200), locked: true as const }, sticky("c", 80, 400)];
    const out = alignItems(items, new Set(["a", "b", "c"]), "left");
    expect(pos(out, "b")).toEqual([50, 200]);
    expect(pos(out, "c")).toEqual([0, 400]);
  });
});

describe("distributeItems", () => {
  it("distributes equal gaps between edges, keeping the outermost", () => {
    const items = [sticky("a", 0, 0, 100), sticky("b", 120, 0, 50), sticky("c", 400, 0, 100)];
    const out = distributeItems(items, new Set(["a", "b", "c"]), "x");
    expect(pos(out, "b")).toEqual([225, 0]);
    expect(pos(out, "c")).toEqual([400, 0]);
  });
  it("keeps the outermost edges in place when an inner item reaches furthest", () => {
    const items = [sticky("a", 0, 0, 100), sticky("b", 50, 200, 350), sticky("c", 300, 400, 50)];
    const out = distributeItems(items, new Set(["a", "b", "c"]), "x");
    const span = (id: string) => [get(out, id).x, get(out, id).x + get(out, id).w];
    expect(Math.min(...["a", "b", "c"].map((id) => span(id)[0]))).toBe(0);
    expect(Math.max(...["a", "b", "c"].map((id) => span(id)[1]))).toBe(400);
  });
  it("needs three items", () => {
    const items = [sticky("a", 0, 0), sticky("b", 300, 0)];
    expect(distributeItems(items, new Set(["a", "b"]), "x")).toBe(items);
  });
});

describe("arrangeGrid", () => {
  it("arranges four items as a 2×2 grid in reading order", () => {
    const items = [sticky("a", 300, 0), sticky("b", 0, 0), sticky("c", 0, 300), sticky("d", 500, 500)];
    const out = arrangeGrid(items, new Set(["a", "b", "c", "d"]));
    expect(["b", "a", "c", "d"].map((id) => pos(out, id))).toEqual([
      [0, 0],
      [120, 0],
      [0, 120],
      [120, 120],
    ]);
  });
  it("keeps a hand-placed row in order when its tops differ by a few pixels", () => {
    const items = [sticky("l", 0, 100), sticky("m", 200, 98), sticky("r", 400, 103), sticky("n", 0, 300)];
    const out = arrangeGrid(items, new Set(["l", "m", "r", "n"]));
    expect(["l", "m", "r", "n"].map((id) => pos(out, id))).toEqual([
      [0, 98],
      [120, 98],
      [0, 218],
      [120, 218],
    ]);
  });
  it("is idempotent on an existing grid", () => {
    const ids = new Set(["a", "b", "c", "d"]);
    const once = arrangeGrid([sticky("a", 300, 0), sticky("b", 0, 0), sticky("c", 0, 300), sticky("d", 500, 500)], ids);
    expect(arrangeGrid(once, ids)).toEqual(once);
  });
});

describe("spreadInFrame", () => {
  const pile = (n: number): BoxItem[] => Array.from({ length: n }, (_, i) => sticky(`n${i}`, 300 + i, 200 + i));
  const idsOf = (notes: BoxItem[]): Set<string> => new Set(notes.map((note) => note.id));

  it("fills the frame's width from its top-left", () => {
    const notes = pile(5);
    const out = spreadInFrame([frame("f", 0, 0, 500, 400), ...notes], idsOf(notes), "f");
    expect(notes.map((note) => pos(out, note.id))).toEqual([
      [20, 20],
      [140, 20],
      [260, 20],
      [380, 20],
      [20, 140],
    ]);
  });
  it("skips the places taken by a heading or a locked note", () => {
    const notes = pile(3);
    const heading = { ...createBoxItem("text", { x: 20, y: 16, w: 340, h: 48 }), id: "h" } as Item;
    const locked: Item = { ...sticky("l", 20, 140), locked: true };
    const out = spreadInFrame([frame("f", 0, 0, 380, 400), heading, locked, ...notes], idsOf(notes), "f");
    expect(notes.map((note) => pos(out, note.id))).toEqual([
      [140, 140],
      [260, 140],
      [20, 260],
    ]);
    expect(pos(out, "l")).toEqual([20, 140]);
  });
  it("continues below a full frame in the same columns, and is idempotent", () => {
    const notes = pile(4);
    const out = spreadInFrame([frame("f", 0, 0, 260, 140), ...notes], idsOf(notes), "f");
    expect(notes.map((note) => pos(out, note.id))).toEqual([
      [20, 20],
      [140, 20],
      [20, 140],
      [140, 140],
    ]);
    expect(spreadInFrame(out, idsOf(notes), "f")).toEqual(out);
  });
  it("starts below a given height", () => {
    const notes = pile(3);
    const out = spreadInFrame([frame("f", 0, 0, 260, 400), ...notes], idsOf(notes), "f", 20, 90);
    expect(notes.map((note) => pos(out, note.id))).toEqual([
      [20, 110],
      [140, 110],
      [20, 230],
    ]);
  });
  it("keeps one column in a frame narrower than a note", () => {
    const notes = pile(2);
    const out = spreadInFrame([frame("f", 0, 0, 80, 80), ...notes], idsOf(notes), "f");
    expect(notes.map((note) => pos(out, note.id))).toEqual([
      [20, 20],
      [20, 140],
    ]);
  });
});

describe("makeSameSize", () => {
  it("leaves frames out: neither resized nor used as the size", () => {
    const out = makeSameSize([frame("f", 0, 0, 560, 380), sticky("a", 700, 0, 100, 100), sticky("b", 900, 0, 160, 160)], new Set(["f", "a", "b"]));
    expect(size(out, "f")).toEqual([560, 380]);
    expect(size(out, "a")).toEqual([160, 160]);
  });
  it("makes all items the size of the largest by area", () => {
    const out = makeSameSize([sticky("a", 0, 0, 100, 100), sticky("b", 0, 0, 200, 150)], new Set(["a", "b"]));
    expect(size(out, "a")).toEqual([200, 150]);
  });
  it.each(PICTURES)("keeps the aspect ratio of an %s when making same size", (_, picture) => {
    const out = makeSameSize([sticky("a", 0, 0, 200, 150), picture("i", 0, 0, 100, 50)], new Set(["a", "i"]));
    expect(size(out, "i")).toEqual([200, 100]);
  });
});

describe("scaleItems", () => {
  it("scales positions and sizes from one box to another", () => {
    const items = [sticky("a", 0, 0, 100, 100), sticky("b", 100, 100, 100, 100)];
    const out = scaleItems(items, new Set(["a", "b"]), { x: 0, y: 0, w: 200, h: 200 }, { x: 0, y: 0, w: 400, h: 100 });
    expect(box(out, "b")).toEqual({ x: 200, y: 50, w: 200, h: 50 });
  });
  it("never makes an item smaller than MIN_SIZE", () => {
    const out = scaleItems([sticky("a", 0, 0, 100, 100)], new Set(["a"]), { x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 5, h: 5 });
    expect(size(out, "a")).toEqual([20, 20]);
  });
  it.each(PICTURES)("keeps the aspect ratio of an %s on a one-axis stretch, scaling around its centre by the smaller factor", (_, picture) => {
    const out = scaleItems([picture("i", 0, 0, 100, 50)], new Set(["i"]), { x: 0, y: 0, w: 100, h: 50 }, { x: 0, y: 0, w: 200, h: 50 });
    expect(box(out, "i")).toEqual({ x: 50, y: 0, w: 100, h: 50 });
  });
  it("keeps a clamped item's top-left at its mapped position, inside the new bounds", () => {
    const out = scaleItems([sticky("a", 0, 0, 100, 100)], new Set(["a"]), { x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 5, h: 5 });
    expect(pos(out, "a")).toEqual([0, 0]);
  });
  it("keeps min-clamped items inside the new bounds", () => {
    const items = [sticky("a", 0, 0), sticky("b", 100, 0), sticky("c", 200, 0)];
    const out = scaleItems(items, new Set(["a", "b", "c"]), { x: 0, y: 0, w: 300, h: 100 }, { x: 0, y: 0, w: 20, h: 100 });
    expect(Math.max(...["a", "b", "c"].map((id) => get(out, id).x + get(out, id).w))).toBe(20);
  });
  it.each(PICTURES)("keeps the aspect ratio of an %s when its scale is clamped", (_, picture) => {
    const out = scaleItems([picture("i", 0, 0, 200, 100)], new Set(["i"]), { x: 0, y: 0, w: 200, h: 100 }, { x: 0, y: 0, w: 5, h: 5 });
    expect(size(out, "i")).toEqual([40, 20]);
  });
  it("does not change font sizes", () => {
    const out = scaleItems([sticky("a", 0, 0)], new Set(["a"]), { x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 300, h: 300 });
    expect((out[0] as StickyItem).fontSize).toBe(18);
  });
  it("scales a selected frame's contents once", () => {
    const items = [frame("f", 0, 0, 200, 200), sticky("n", 50, 50, 50, 50)];
    const out = scaleItems(items, new Set(["f", "n"]), { x: 0, y: 0, w: 200, h: 200 }, { x: 0, y: 0, w: 400, h: 400 });
    expect(box(out, "n")).toEqual({ x: 100, y: 100, w: 100, h: 100 });
  });
});

describe("turned items", () => {
  const turned = (id: string, x: number, y: number, w: number, h: number, angle: number): BoxItem => ({ ...sticky(id, x, y, w, h), angle });

  it("align by the box around them", () => {
    const out = alignItems([turned("a", 100, 0, 200, 100, 90), sticky("b", 0, 300)], new Set(["a", "b"]), "left");
    expect(pos(out, "a")).toEqual([-50, 0]);
    expect(outerBox(get(out, "a")).x).toBe(0);
  });

  it("keep the top left of the box around them when made the same size", () => {
    const out = makeSameSize([turned("a", 0, 0, 100, 50, 90), sticky("b", 300, 0, 200, 100)], new Set(["a", "b"]));
    expect(size(out, "a")).toEqual([200, 100]);
    expect(outerBox(get(out, "a"))).toEqual({ x: 25, y: -25, w: 100, h: 200 });
  });

  it("keep their proportions when resized with others", () => {
    const items = [turned("a", 0, 0, 100, 50, 90), sticky("b", 300, 0)];
    const ids = new Set(["a", "b"]);
    const from = { x: 25, y: -25, w: 375, h: 125 };
    const to = { x: 25, y: -25, w: 750, h: 125 };
    const out = scaleItems(items, ids, from, to);
    expect(size(out, "a")).toEqual([100, 50]);
    expect(get(out, "a").angle).toBe(90);
    expect(outerBox(get(out, "a"))).toEqual({ x: 50, y: -25, w: 50, h: 100 });
    const doubled = scaleItems(items, ids, from, { x: 25, y: -25, w: 750, h: 250 });
    expect(size(doubled, "a")).toEqual([200, 100]);
    expect(outerBox(get(doubled, "a"))).toEqual({ x: 25, y: -25, w: 100, h: 200 });
  });
});
