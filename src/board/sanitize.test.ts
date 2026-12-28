import { describe, expect, it } from "vitest";
import { MAX_BOARD_BYTES } from "../../shared/protocol";
import type { ConnectorItem, IconItem, ImageItem, Item } from "./model";
import { isValidItem, itemSize, withinBoardLimits } from "./sanitize";
import { MAX_ICON_PATHS } from "./svgIcon";

const connector = (id: string): ConnectorItem => ({ id, kind: "connector", from: "a", to: "b", color: "#000000" });

describe("connector routes and labels", () => {
  it("accepts known routes and text labels on connectors", () => {
    expect(isValidItem({ ...connector("c"), route: "rounded", label: "yes" })).toBe(true);
    expect(isValidItem({ ...connector("c"), route: "angled" })).toBe(true);
  });
  it("rejects unknown routes and non-string labels", () => {
    expect(isValidItem({ ...connector("c"), route: "curvy" })).toBe(false);
    expect(isValidItem({ ...connector("c"), label: 3 })).toBe(false);
    expect(isValidItem({ ...connector("c"), route: "__proto__" })).toBe(false);
  });
});

describe("itemSize", () => {
  it("counts fields this version does not know, so a board cannot be filled past its limit with them", () => {
    const later = { ...connector("c"), later: { notes: ["x".repeat(10_000)] } } as unknown as Item;
    expect(isValidItem(later)).toBe(true);
    expect(itemSize(later)).toBeGreaterThan(itemSize(connector("c")) + 9_999);
  });

  it("counts a connector's label", () => {
    expect(itemSize({ ...connector("c"), label: "x".repeat(10_000) })).toBeGreaterThan(itemSize(connector("c")) + 9_999);
  });
});

describe("withinBoardLimits", () => {
  const image = (id: string, src: string): ImageItem => ({ id, kind: "image", x: 0, y: 0, w: 1, h: 1, src });
  const big = `data:image/png;base64,${"A".repeat(MAX_BOARD_BYTES / 3)}`;

  it("counts image data shared by several images once", () => {
    const items = [image("a", big), image("b", big), image("c", big), image("d", big)];
    expect(withinBoardLimits(items)).toBe(items);
  });

  it("keeps the leading items when different image data exceeds the limit", () => {
    const items = ["a", "b", "c", "d"].map((id) => image(id, `${big}${id}`));
    expect(withinBoardLimits(items).map((item) => item.id)).toEqual(["a", "b"]);
  });
});

describe("isValidItem: item options", () => {
  const shape = { id: "s", kind: "shape", shape: "diamond", x: 0, y: 0, w: 100, h: 60, text: "", color: "#ffffff", fontSize: 16 };
  const connector = { id: "c", kind: "connector", from: "a", to: "b", color: "#212121" };

  it("accepts diamonds, see-through fills, the mono font and arrowhead choices", () => {
    expect(isValidItem({ ...shape, fillOpacity: 0.5, font: "mono" })).toBe(true);
    expect(isValidItem({ ...connector, ends: "both" })).toBe(true);
    expect(isValidItem({ ...connector, ends: "none" })).toBe(true);
  });

  it("rejects unknown outlines, fonts, opacities and arrowheads", () => {
    expect(isValidItem({ ...shape, shape: "hexagon" })).toBe(false);
    expect(isValidItem({ ...shape, shape: "__proto__" })).toBe(false);
    expect(isValidItem({ ...shape, font: "comic" })).toBe(false);
    for (const typeface of ["serif", "hand", "name:Company Sans", `name:${"x".repeat(255)}`, "from a later version"]) expect(isValidItem({ ...shape, typeface })).toBe(true);
    for (const typeface of ["", "x".repeat(301), 3]) expect(isValidItem({ ...shape, typeface })).toBe(false);
    expect(isValidItem({ ...shape, fillOpacity: 0 })).toBe(false);
    expect(isValidItem({ ...shape, fillOpacity: "0.5" })).toBe(false);
    expect(isValidItem({ ...connector, ends: "end" })).toBe(false);
  });

  it("checks the outline of shapes and frames, and lets styles through that a later version may add", () => {
    const box = { id: "s", x: 0, y: 0, w: 100, h: 60, text: "", color: "#ffffff" };
    for (const item of [{ ...box, kind: "shape", shape: "rect", fontSize: 16 }, { ...box, kind: "frame" }]) {
      expect(isValidItem({ ...item, lineColor: "#e53935", lineWidth: 0, lineStyle: "dashed" })).toBe(true);
      expect(isValidItem({ ...item, lineWidth: 40, lineStyle: "dotted" })).toBe(true);
      expect(isValidItem({ ...item, lineColor: "red" })).toBe(false);
      expect(isValidItem({ ...item, lineColor: "url(#x)" })).toBe(false);
      expect(isValidItem({ ...item, lineWidth: -1 })).toBe(false);
      expect(isValidItem({ ...item, lineWidth: 41 })).toBe(false);
      expect(isValidItem({ ...item, lineWidth: "6" })).toBe(false);
      expect(isValidItem({ ...item, lineStyle: "x".repeat(33) })).toBe(false);
      expect(isValidItem({ ...item, lineStyle: true })).toBe(false);
    }
  });

  it("checks a frame's fill opacity like a shape's and accepts frames without one", () => {
    const frame = { id: "f", kind: "frame", x: 0, y: 0, w: 400, h: 300, text: "Area", color: "#505ade" };
    expect(isValidItem(frame)).toBe(true);
    expect(isValidItem({ ...frame, fillOpacity: 1 })).toBe(true);
    expect(isValidItem({ ...frame, fillOpacity: 0.3 })).toBe(true);
    expect(isValidItem({ ...frame, fillOpacity: 0 })).toBe(false);
    expect(isValidItem({ ...frame, fillOpacity: 1.5 })).toBe(false);
    expect(isValidItem({ ...frame, fillOpacity: "1" })).toBe(false);
  });

  it("accepts a frame's place in the list only as a number from 0", () => {
    const frame = { id: "f", kind: "frame", x: 0, y: 0, w: 400, h: 300, text: "Area", color: "#505ade" };
    for (const order of [undefined, 0, 12]) expect(isValidItem({ ...frame, order })).toBe(true);
    for (const order of [-1, NaN, Infinity, "1", null]) expect(isValidItem({ ...frame, order })).toBe(false);
  });

  it("ignores a place in the list on other items, like any unknown field", () => {
    const sticky = { id: "s", kind: "sticky", x: 0, y: 0, w: 200, h: 200, text: "Note", color: "#fff59d", fontSize: 16 };
    expect(isValidItem({ ...sticky, unknown: "x" })).toBe(true);
    expect(isValidItem({ ...sticky, order: 3 })).toBe(true);
  });
});

it("accepts a connector's label position only within the connector", () => {
  const connector = { id: "c", kind: "connector", from: "a", to: "b", color: "#000000", label: "x" };
  for (const labelAt of [0, 0.5, 1]) expect(isValidItem({ ...connector, labelAt })).toBe(true);
  for (const labelAt of [-0.1, 1.1, NaN, "0.5", null]) expect(isValidItem({ ...connector, labelAt })).toBe(false);
});

describe("icons", () => {
  const icon = { id: "i", kind: "icon", x: 0, y: 0, w: 200, h: 100, path: "M0 0h20v10z", evenOddPath: "", vx: 5, vy: 6, vw: 20, vh: 10, color: "#000000" };

  it("accepts path data under either fill rule", () => {
    expect(isValidItem(icon)).toBe(true);
    expect(isValidItem({ ...icon, path: "", evenOddPath: icon.path })).toBe(true);
  });

  it.each([
    { path: "" },
    { path: "M0 0<script>" },
    { path: undefined },
    { evenOddPath: "url(x)" },
    { vw: 0 },
    { vh: -1 },
    { vx: NaN },
    { color: "red" },
  ])("rejects %o", (patch) => {
    expect(isValidItem({ ...icon, ...patch })).toBe(false);
  });

  it("counts both paths towards the board limit", () => {
    const sizeOf = (path: string, evenOddPath: string): number => itemSize({ ...icon, path, evenOddPath } as IconItem);
    expect(sizeOf("M0 0h1", "M0 0")).toBe(sizeOf("M0 0", "M0 0") + 2);
  });

  it("charges every path, so a full board stays quick to draw", () => {
    const lines = Array(MAX_ICON_PATHS).fill("M0 0h1v1").join("\n");
    const icons = Array.from({ length: 5000 }, (_, i) => ({ ...icon, id: `i${i}`, path: lines }) as IconItem);
    expect(icons.every(isValidItem)).toBe(true);
    expect(withinBoardLimits(icons).length * MAX_ICON_PATHS).toBeLessThan(250_000);
  });

  it("limits the paths of both fill rules together", () => {
    const lines = Array(MAX_ICON_PATHS).fill("M0 0").join("\n");
    expect(isValidItem({ ...icon, path: lines, evenOddPath: "" })).toBe(true);
    expect(isValidItem({ ...icon, path: lines, evenOddPath: "M0 0" })).toBe(false);
  });
});

describe("formatted text", () => {
  const note = { id: "n", kind: "sticky", x: 0, y: 0, w: 100, h: 100, text: "ab", color: "#ffffff", fontSize: 16 };
  const targets = [note, { ...connector("c"), label: "ab" }];
  const valid = (runs: unknown): boolean[] => targets.map((item) => isValidItem({ ...item, runs }));
  const attributes = (value: unknown): unknown => [{ insert: "ab", attributes: value }];

  it("accepts runs, also when they do not match the text", () => {
    expect(valid([{ insert: "a", attributes: { bold: true, italic: true, strike: true } }, { insert: "b" }])).toEqual([true, true]);
    expect(valid([{ insert: "older" }])).toEqual([true, true]);
  });

  it("accepts formats a later release may add, within limits", () => {
    expect(valid(attributes({ underline: true, color: "#ff0000", size: 3 }))).toEqual([true, true]);
    expect(valid(attributes({ ["x".repeat(33)]: true }))).toEqual([false, false]);
    expect(valid(attributes({ link: "x".repeat(65) }))).toEqual([false, false]);
    expect(valid(attributes({ link: {} }))).toEqual([false, false]);
    expect(valid(attributes(Object.fromEntries([..."123456789"].map((n) => [`f${n}`, true]))))).toEqual([false, false]);
  });

  it.each([
    ["no list", "x"],
    ["no objects", ["a"]],
    ["an empty run", [{ insert: "" }]],
    ["a number", [{ insert: 1 }]],
    ["an embed", [{ insert: {} }]],
    ["another operation", [{ insert: "a", retain: 1 }]],
    ["a format that is not true", attributes({ bold: 1 })],
    ["attributes that are no object", attributes("bold")],
    ["more text than a label holds", [{ insert: "x".repeat(20_000) }, { insert: "y" }]],
  ])("rejects %s", (_what, runs) => {
    expect(valid(runs)).toEqual([false, false]);
  });

  it("counts the text of the runs", () => {
    const plain = { ...connector("c"), label: "ab" };
    const runs = [{ insert: "x".repeat(10_000) }];
    expect(itemSize({ ...plain, runs })).toBeGreaterThan(itemSize(plain) + 9_999);
  });

  it("counts formats a later release may add, of which a run may carry a lot", () => {
    const attributes = Object.fromEntries([..."12345678"].map((n) => [n.repeat(32), "x".repeat(64)]));
    const item = { ...note, text: "a".repeat(5000), runs: Array.from({ length: 5000 }, () => ({ insert: "a", attributes })) };
    expect(isValidItem(item)).toBe(true);
    expect(itemSize(item as unknown as Item)).toBeGreaterThan(5000 * 8 * (32 + 64));
  });

  it.each([5, {}, [null], [{}]])("counts %j in place of runs on items whose text has no formats like any field it does not know", (runs) => {
    const frame = { id: "f", kind: "frame", x: 0, y: 0, w: 100, h: 100, text: "Frame", color: "#ffffff" };
    const item = { ...frame, runs };
    expect(isValidItem(item)).toBe(true);
    expect(itemSize(item as unknown as Item)).toBe(itemSize(frame as Item) + "runs".length + JSON.stringify(runs).length);
    expect(withinBoardLimits([item as unknown as Item])).toHaveLength(1);
  });
});

describe("isValidItem: angles", () => {
  const box = { id: "i", x: 0, y: 0, w: 100, h: 60, color: "#ffffff" };
  const text = { ...box, text: "", fontSize: 16 };
  const icon = { ...box, kind: "icon", path: "M0 0h20v10z", evenOddPath: "", vx: 0, vy: 0, vw: 20, vh: 10 };
  const ink = { ...box, kind: "ink", path: "M0 0L1 1", vw: 10, vh: 10, width: 2 };
  const turnable = [{ ...text, kind: "sticky" }, { ...text, kind: "text" }, { ...text, kind: "shape", shape: "rect" }, icon, ink];

  it("accepts 0 to 360 degrees on items that can turn", () => {
    for (const item of turnable) {
      expect(isValidItem({ ...item })).toBe(true);
      expect(isValidItem({ ...item, angle: 45 })).toBe(true);
    }
  });

  it("rejects anything else, and any angle on frames and connectors", () => {
    for (const angle of ["45", NaN, -1, 360.5, null]) expect(isValidItem({ ...turnable[0], angle })).toBe(false);
    expect(isValidItem({ ...text, kind: "frame" })).toBe(true);
    expect(isValidItem({ ...text, kind: "frame", angle: 45 })).toBe(false);
    expect(isValidItem({ ...connector("c"), angle: 45 })).toBe(false);
  });
});
