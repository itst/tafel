import { describe, expect, it } from "vitest";
import { convertConceptboard, hexColor, iconSvg, shapeOf, isConceptboardExport, overWhite, plainText, sniffImageType } from "./conceptboard";
import type { Item } from "./model";
import { isValidItem } from "./sanitize";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const JPEG_START = "/9j/4AAQSkZJRgABAQAAAQABAAD";

const board = (changes: unknown[], images: unknown[] = []) => ({ ITEMS: { changes }, BOARD_NAME: "Board", SNAPS: { images } });

const note = {
  a: { x: -655, y: -265 },
  b: { x: -495, y: -105 },
  z: "0",
  fc: "#fff47b",
  id: "note",
  rt: { root: [[{ p: 1, t: "Kar" }, { t: "te" }], [{ t: "zwei" }]] },
  ts: "18",
  type: "hybridShape",
  subtype: "hs_note",
  del: null,
};
const triangle = { a: { x: 339, y: -105 }, b: { x: 600, y: 129 }, z: "1", fc: "#fff", fo: "100", id: "tri", type: "hybridShape", subtype: "hs_otria" };
const curve = {
  a: { x: 339, y: 12 },
  b: { x: -495, y: -185 },
  z: "6",
  ct: "curve",
  id: "line",
  la: "both",
  lc: "#000",
  lw: "3",
  pa: { type: "pa", points: [{ x: -78, y: 12 }, { x: -78, y: -185 }] },
  conn: [
    { id: "note", att: "source" },
    { id: "tri", att: "target" },
  ],
  type: "line",
};

const kinds = (items: Item[]) => items.map((item) => item.kind);

describe("isConceptboardExport", () => {
  it("recognizes a Conceptboard download and nothing else", () => {
    expect(isConceptboardExport(board([]))).toBe(true);
    expect(isConceptboardExport({ format: "tafel", version: 1, items: [] })).toBe(false);
    expect(isConceptboardExport(null)).toBe(false);
  });
});

describe("helpers", () => {
  it("maps Conceptboard shape names to Tafel shapes, rectangles for the rest", () => {
    expect(["hs_rect", "hs_otria", "hs_ellipse", "hs_diamond", "hs_cylinder", "hs_callout", "hs_cloud", "hs_star", "hs_hexagon"].map(shapeOf)).toEqual([
      "rect",
      "triangle",
      "ellipse",
      "diamond",
      "cylinder",
      "speech",
      "cloud",
      "star",
      "rect",
    ]);
  });

  it("expands short hex colors and rejects others", () => {
    expect(hexColor("#fFf")).toBe("#ffffff");
    expect(hexColor("#A3D07D")).toBe("#a3d07d");
    expect(hexColor("transparent")).toBeUndefined();
  });

  it("blends a color over white", () => {
    expect(overWhite("#000000", 0.5)).toBe("#808080");
    expect(overWhite("#a3d07d", 1)).toBe("#a3d07d");
  });

  it("joins rich text runs and paragraphs", () => {
    expect(plainText(note)).toBe("Karte\nzwei");
    expect(plainText({ text: "plain" })).toBe("plain");
    expect(plainText({ rt: null, text: null })).toBe("");
  });

  it("reads text nested in paragraph and list blocks", () => {
    const nested = { rt: { root: [[{ p: 1, root: [[{ b: 1, t: "I like " }, { t: "it" }]] }]] } };
    expect(plainText(nested)).toBe("I like it");
    const empty = { rt: { root: [[{ p: 1, root: [[{ ln: 1 }]] }]] } };
    expect(plainText(empty)).toBe("");
    const list = {
      rt: {
        root: [
          [{ ul: 1, root: [[{ t: "One", li: 1 }]] }],
          [{ p: 1, root: [[{ ln: 1 }]] }],
          [{ ul: 1, root: [[{ t: "Two", li: 1 }]] }],
          [{ ol: 1, root: [[{ t: "First" }], [{ t: "Second" }]] }],
        ],
      },
    };
    expect(plainText(list)).toBe("\u2022 One\n\n\u2022 Two\n1. First\n2. Second");
    expect(plainText({ rt: { root: [[{ t: "a" }, { ln: 1 }, { t: "b" }]] } })).toBe("a\nb");
  });

  it("finds the real image type behind a wrong label", () => {
    expect(sniffImageType(JPEG_START, "image/png")).toBe("image/jpeg");
    expect(sniffImageType(PNG, "image/jpeg")).toBe("image/png");
  });
});

describe("convertConceptboard", () => {
  it("turns a titled outlined area into a frame with that title", () => {
    const area = { a: { x: 0, y: 0 }, b: { x: 600, y: 900 }, z: "1", id: "area", fc: "#FFFFFF", fo: "100", rt: { root: [[{ p: 1, root: [[{ ln: 1 }]] }]] }, title: "I like", outline: true, type: "hybridShape", subtype: "hs_rect" };
    const caption = { ...area, id: "cap", z: "2", outline: null, title: "Business Process Model Diagram", a: { x: 10, y: 10 }, b: { x: 300, y: 40 }, rt: { root: [[{ p: 1, root: [[{ t: "Caption" }]] }]] } };
    const { items } = convertConceptboard(board([area, caption]));
    expect(items.every(isValidItem)).toBe(true);
    expect(items[0]).toMatchObject({ kind: "frame", text: "I like", w: 600, h: 900, fillOpacity: 1 });
    const faint = convertConceptboard(board([{ ...area, fo: "30" }])).items[0];
    expect(faint).toMatchObject({ kind: "frame", fillOpacity: 0.3 });
    expect(items[1]).toMatchObject({ kind: "shape", text: "Caption" });
  });

  it("redraws icons as tinted SVG images and turns see-through captions into text", () => {
    const iconJSON = JSON.stringify({ name: "svg", attrs: { viewBox: "0 0 64 64" }, childs: [{ name: "path", attrs: { d: "M0 0L64 64z", fill: "#202020" } }] });
    const icon = { a: { x: 0, y: 0 }, b: { x: 60, y: 60 }, z: "1", id: "icon", fc: "#868DE8", type: "hybridShape", subtype: "hs_svg", iconJSON };
    const caption = { a: { x: 0, y: 70 }, b: { x: 500, y: 130 }, z: "2", id: "cap", fc: "#FFFFFF", fo: "0", lw: "0", tc: "#012BC7", ts: "48", rt: { root: [[{ p: 1, root: [[{ b: 1, t: "I wish" }]] }]] }, type: "hybridShape", subtype: "hs_rect" };
    const group = { id: "g", ids: ["icon", "cap"], type: "group" };
    const { items, images, total } = convertConceptboard(board([icon, caption, group]));
    expect(total).toBe(2);
    expect(items[0]).toMatchObject({ kind: "image", src: "", w: 60, h: 60 });
    expect(images).toEqual([{ id: items[0].id, type: "image/svg+xml", data: expect.any(String) }]);
    expect(atob(images[0].data)).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="120" height="120"><path d="M0 0L64 64z" fill="#868de8"/></svg>');
    expect(items[1]).toMatchObject({ kind: "text", text: "I wish", color: "#012bc7", fontSize: 48 });
    expect(items.every((item) => item.kind === "image" || isValidItem(item))).toBe(true);
  });

  it("keeps nothing but plain path data from an icon", () => {
    const svg = (childs: unknown[], viewBox = "0 0 64 64") => JSON.stringify({ name: "svg", attrs: { viewBox }, childs });
    expect(iconSvg(svg([{ name: "path", attrs: { d: 'M0 0"/><script>alert(1)</script><path d="' } }]), "#000000", 10, 10)).toBeUndefined();
    expect(iconSvg(svg([{ name: "script", attrs: { d: "M0 0" } }]), "#000000", 10, 10)).toBeUndefined();
    expect(iconSvg(svg([{ name: "path", attrs: { d: "M0 0" } }], '0 0 64 64" onload="x'), "#000000", 10, 10)).toBeUndefined();
    expect(iconSvg("not json", "#000000", 10, 10)).toBeUndefined();
    expect(iconSvg(svg([{ name: "path", attrs: { d: "M0 0L1 1", onclick: "x" } }]), "#000000", 400, 10)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="512" height="20"><path d="M0 0L1 1" fill="#000000"/></svg>',
    );
  });

  it("converts notes, shapes and text into valid items with their boxes", () => {
    const text = { a: { x: 8, y: -383 }, b: { x: 308, y: -323 }, z: "3", id: "t", rt: { root: [[{ t: "Text" }]] }, tc: "#000", ts: "48", type: "textBlock" };
    const { items, name } = convertConceptboard(board([note, triangle, text]));
    expect(name).toBe("Board");
    expect(items.every(isValidItem)).toBe(true);
    expect(items[0]).toMatchObject({ kind: "sticky", x: -655, y: -265, w: 160, h: 160, text: "Karte\nzwei", color: "#fff47b", fontSize: 18 });
    expect(items[1]).toMatchObject({ kind: "shape", shape: "triangle", color: "#ffffff", w: 261, h: 234 });
    expect(items[1]).not.toHaveProperty("fillOpacity");
    expect(items[2]).toMatchObject({ kind: "text", text: "Text", color: "#000000", fontSize: 48 });
  });

  it("maps shape kinds Tafel has and see-through fills", () => {
    const { items } = convertConceptboard(
      board([
        { ...triangle, id: "e", subtype: "hs_ellipse", fo: "40" },
        { ...triangle, id: "d", subtype: "hs_diamond", fc: "transparent" },
      ]),
    );
    expect(items[0]).toMatchObject({ shape: "ellipse", fillOpacity: 0.4 });
    expect(items[1]).toMatchObject({ shape: "diamond", fillOpacity: 0.1 });
  });

  it("stacks items by z, keeping file order for ties, and drops deleted ones", () => {
    const { items } = convertConceptboard(
      board([
        { ...triangle, id: "top", z: "5", fc: "#000001" },
        { ...triangle, id: "gone", z: "2", del: true },
        { ...triangle, id: "bottom", z: "-1", fc: "#000002" },
        { ...triangle, id: "tie", z: "5", fc: "#000003" },
      ]),
    );
    expect(items.map((item) => (item.kind === "shape" ? item.color : ""))).toEqual(["#000002", "#000001", "#000003"]);
  });

  it("turns a line between two items into a connector", () => {
    const { items } = convertConceptboard(board([note, triangle, curve]));
    const [sticky, shape, connector] = items;
    expect(connector).toEqual({ id: connector.id, kind: "connector", from: sticky.id, to: shape.id, color: "#000000", route: "rounded", ends: "both" });
  });

  it("points a start-only arrow the other way, and keeps lines without arrows plain", () => {
    const start = convertConceptboard(board([note, triangle, { ...curve, la: "start", ct: "straight" }])).items;
    expect(start[2]).toMatchObject({ from: start[1].id, to: start[0].id });
    expect(start[2]).not.toHaveProperty("ends");
    expect(start[2]).not.toHaveProperty("route");
    const none = convertConceptboard(board([note, triangle, { ...curve, la: "none", ct: "elbow" }])).items;
    expect(none[2]).toMatchObject({ ends: "none", route: "angled" });
  });

  it("draws a free-standing line as ink with its arrowheads", () => {
    const line = { a: { x: 426, y: 61 }, b: { x: 394, y: 380 }, ct: "straight", id: "free", la: "both", lc: "#000", lw: "3", pa: null, conn: [], type: "line" };
    const [ink] = convertConceptboard(board([line])).items;
    expect(isValidItem(ink)).toBe(true);
    expect(ink).toMatchObject({ kind: "ink", color: "#000000", width: 3 });
    expect(ink.kind === "ink" && ink.path.match(/M/g)?.length).toBe(3);
  });

  it("draws a pen stroke as ink, its transparency blended over white", () => {
    const pen = {
      a: { x: 74, y: -327 },
      z: "4",
      lc: "#a3d07d",
      lo: "50",
      lw: "21",
      pa: { type: "pa", points: [{ x: 128, y: -327 }, { x: 182, y: -326.9 }, { x: 236, y: -329 }] },
      type: "freeLine",
    };
    const [ink] = convertConceptboard(board([pen])).items;
    expect(isValidItem(ink)).toBe(true);
    expect(ink).toMatchObject({ kind: "ink", x: 74 - 21, w: 162 + 42, width: 21, color: overWhite("#a3d07d", 0.5) });
  });

  it("returns images with an empty src and their data, skipping missing pictures", () => {
    const image = { a: { x: 0, y: 0 }, b: { x: 100, y: 50 }, z: "7", id: "img", src: "snap", type: "image" };
    const lost = { ...image, id: "lost", src: "nowhere" };
    const result = convertConceptboard(board([image, lost], [{ rawData: PNG, mimeType: "image/png", id: "snap" }]));
    expect(result.items).toEqual([{ id: result.items[0].id, kind: "image", x: 0, y: 0, w: 100, h: 50, src: "" }]);
    expect(result.images).toEqual([{ id: result.items[0].id, data: PNG, type: "image/png" }]);
    expect(result.total).toBe(2);
  });

  it("skips unknown item types and malformed entries", () => {
    const { items, total } = convertConceptboard(board([{ type: "comment", a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }, 42, { ...note, a: null }]));
    expect(items).toEqual([]);
    expect(total).toBe(3);
  });
});

describe("withBackdropsAsFrames", () => {
  it("turns an unlabelled shape holding items above it into a frame, keeping labelled and lone shapes", () => {
    const backdrop = { ...triangle, id: "bg", a: { x: 0, y: 0 }, b: { x: 1000, y: 800 }, z: "-1", fo: "100" };
    const inside = { ...triangle, id: "in", a: { x: 10, y: 10 }, b: { x: 100, y: 100 } };
    const labelled = { ...backdrop, id: "lab", rt: { root: [[{ t: "Area" }]] } };
    const { items } = convertConceptboard(board([backdrop, labelled, inside, { ...triangle, id: "lone" }]));
    expect(kinds(items)).toEqual(["frame", "shape", "shape", "shape"]);
    expect(items[0]).toMatchObject({ x: 0, y: 0, w: 1000, h: 800, text: "", color: "#ffffff", fillOpacity: 1 });
    expect(isValidItem(items[0])).toBe(true);
  });

  it("leaves a shape alone when the items it contains lie below it", () => {
    const small = { ...triangle, id: "in", a: { x: 10, y: 10 }, b: { x: 100, y: 100 }, z: "0" };
    const cover = { ...triangle, id: "cover", a: { x: 0, y: 0 }, b: { x: 1000, y: 800 }, z: "1" };
    expect(kinds(convertConceptboard(board([cover, small])).items)).toEqual(["shape", "shape"]);
  });
});

it("gives kinds back to front for a whole board", () => {
  expect(kinds(convertConceptboard(board([curve, triangle, note])).items)).toEqual(["sticky", "shape", "connector"]);
});

describe("outlines", () => {
  const shape = (id: string, x: number, more: object) => ({ a: { x, y: 380 }, b: { x: x + 160, y: 480 }, z: "0", fc: "#fff", fo: "100", id, ls: "solid", lw: "5", rt: null, sc: "#c7c7c7", text: null, title: null, outline: null, type: "hybridShape", subtype: "hs_rrect", del: null, ...more });
  const section = { ...shape("section", 1000, {}), b: { x: 1813, y: 936 }, z: "-1", lw: "0", sc: "#1f1f1f", ts: "48", rt: { root: [[{ p: 1, t: "Titel des Abschnitts" }]] }, outline: "true", subtype: "hs_rect" };
  const convert = (...changes: unknown[]) => convertConceptboard(board(changes)).items;

  it("keeps the width, color and dashes of a shape's outline", () => {
    const items = convert(shape("usual", 0, {}), shape("thick", 200, { lw: "21", sc: "#E4261B" }), shape("dashed", 400, { ls: "dash", sc: "#e4261b" }), shape("none", 600, { lw: "0" }));
    expect(items[0]).toMatchObject({ kind: "shape", lineWidth: 5, lineColor: "#c7c7c7" });
    expect(items[0]).not.toHaveProperty("lineStyle");
    expect(items[1]).toMatchObject({ lineWidth: 21, lineColor: "#e4261b" });
    expect(items[2]).toMatchObject({ lineWidth: 5, lineColor: "#e4261b", lineStyle: "dashed" });
    expect(items[3]).toMatchObject({ lineWidth: 0 });
    expect(items.every((item) => isValidItem({ ...item }))).toBe(true);
  });

  it("keeps the usual outline where the download has none or one it cannot read, and limits its width", () => {
    const [odd, huge, missing] = convert(triangle, shape("odd", 0, { lw: "wide", sc: "red", ls: 3 }), shape("huge", 200, { lw: "900" }));
    for (const item of [missing, odd]) for (const field of ["lineWidth", "lineColor", "lineStyle"]) expect(item).not.toHaveProperty(field);
    expect(huge).toMatchObject({ lineWidth: 40 });
    expect(isValidItem({ ...huge })).toBe(true);
  });

  it("makes a section with its title as text a frame, with the section's outline", () => {
    const [frame] = convert(section);
    expect(frame).toMatchObject({ kind: "frame", text: "Titel des Abschnitts", color: "#ffffff", fillOpacity: 1, lineWidth: 0, w: 813 });
    expect(convert({ ...section, rt: { root: [[{ t: "Two" }], [{ t: "lines" }]] } })[0]).toMatchObject({ kind: "frame", text: "Two lines" });
    expect(convert({ ...section, outline: "false" })[0].kind).toBe("shape");
    expect(convert({ ...section, title: "Title" })[0]).toMatchObject({ kind: "shape", text: "Titel des Abschnitts" });
  });

  it("keeps the outline of a backdrop that becomes a frame", () => {
    const backdrop = { ...shape("backdrop", 0, { lw: "21", sc: "#e4261b" }), b: { x: 900, y: 900 }, z: "-1" };
    expect(convert(backdrop, shape("inside", 200, {}))[0]).toMatchObject({ kind: "frame", lineWidth: 21, lineColor: "#e4261b" });
  });
});

it("does not count groups and settings as items that could not be imported", () => {
  const setting = { id: "s", del: null, ids: [], type: "setting", settings: null };
  expect(convertConceptboard(board([setting, { id: "g", type: "group" }, triangle, { id: "t", type: "table" }])).total).toBe(2);
});
