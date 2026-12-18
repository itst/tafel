import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { changeBoard, checkBoard, type CheckedBoard, type CheckResult } from "../server/boardChecks.ts";
import { ITEM_FIELDS } from "../shared/boardItems.ts";

const root = resolve(import.meta.dirname, "..");
const note = (id: string, x: number, y: number, more: object = {}) => ({ id, kind: "sticky", x, y, w: 160, h: 160, text: id, color: "#fff176", fontSize: 18, ...more });
const frame = (id: string, x: number, y: number, w: number, h: number) => ({ id, kind: "frame", x, y, w, h, text: id, color: "#eceff1", fillOpacity: 1 });
const shape = (id: string, x: number, y: number, more: object = {}) => ({ id, kind: "shape", shape: "rect", x, y, w: 180, h: 110, text: id, color: "#bbdefb", fontSize: 18, ...more });
const arrow = (id: string, from: string, to: string, more: object = {}) => ({ id, kind: "connector", from, to, color: "#90a4ae", ...more });
const errors = (items: unknown) => (checkBoard("Board", items) as { errors: string[] }).errors;
const warnings = (items: unknown) => (checkBoard("Board", items) as { warnings: string[] }).warnings;
const boardOf = (result: CheckResult): CheckedBoard => {
  if ("errors" in result) throw new Error(result.errors.join("\n"));
  return result.board;
};
const boardsIn = (folder: string): [string, { name: string; items: unknown[] }][] =>
  readdirSync(join(root, folder))
    .filter((file) => file.endsWith(".tafel.json"))
    .map((file) => [`${folder}/${file}`, JSON.parse(readFileSync(join(root, folder, file), "utf8"))]);
const guide = readFileSync(join(root, "mcp/guide.md"), "utf8");

describe("checkBoard", () => {
  it("names the item and the field that is wrong", () => {
    expect(errors([note("a", 0, 0, { color: "blue" })])).toEqual(['Item "a" (sticky): color must look like "#1e88e5", got "blue".']);
  });

  it.each([
    ["not a list", "x", /items must be a list/],
    ["an item that is a text", ["x"], /Item number 1 must be an object/],
    ["a kind that cannot be a text", [{ kind: { toString: 1 } }], /Item number 1/],
    ["an item without id", [{ ...note("a", 0, 0), id: undefined }], /Item number 1: id must be/],
    ["an id used twice", [note("a", 0, 0), note("a", 400, 0)], /"a" is used twice/],
    ["an arrow to nothing", [note("a", 0, 0), arrow("c", "a", "b")], /"c".*"b" does not exist/],
    ["an arrow to an arrow", [note("a", 0, 0), arrow("c", "a", "a"), arrow("d", "a", "c")], /"d".*"c" is an arrow/],
    ["a photo", [{ id: "p", kind: "image", x: 0, y: 0, w: 9, h: 9, src: "data:" }], /photos are not possible/],
    ["a frame's order that is no number", [{ id: "f", kind: "frame", x: 0, y: 0, w: 400, h: 300, text: "Area", color: "#505ade", order: "1" }], /"f" \(frame\): order must be a number, 0 or more, got "1"/],
    ["an unknown kind", [{ id: "p", kind: "table" }], /kind must be one of/],
    ["a missing field", [note("a", 0, 0, { text: undefined })], /"a" \(sticky\): text must be a text.*, but is missing/],
    ["a pen path with line breaks", [{ id: "i", kind: "ink", x: 0, y: 0, w: 9, h: 9, vw: 9, vh: 9, path: "M0 0L1 1\nM2 2L3 3", color: "#212121", width: 3 }], /"i" \(ink\): path must be one line/],
    ["too many items", Array.from({ length: 1001 }, (_, i) => note(`n${i}`, i * 200, 0)), /at most 1000 items/],
    ["too much data", Array.from({ length: 20 }, (_, i) => note(`n${i}`, i * 200, 0, { text: "x".repeat(15_000) })), /at most 256 KB/],
  ])("refuses %s", (_, items, message) => expect(errors(items)[0]).toMatch(message));

  it("refuses a board without a name", () => {
    expect(checkBoard("  ", [])).toEqual({ errors: ["name must be a text of 1 to 200 characters."] });
  });

  it.each([
    ["partly covering notes", [note("a", 0, 0), note("b", 80, 80)], /"a" and "b" partly cover each other/],
    ["a note hidden by another", [note("a", 0, 0), note("b", 10, 10, { w: 100, h: 100 })], /"a" and "b" partly cover each other/],
    ["a note sticking out of its frame", [frame("f", 0, 0, 400, 300), note("a", 300, 100)], /"a" sticks out of frame "f"/],
    ["text that does not fit", [note("a", 0, 0, { text: "word ".repeat(120) })], /"a".*probably does not fit/],
    ["a text that runs on below its box", [{ id: "t", kind: "text", x: 0, y: 0, w: 200, h: 30, text: "word ".repeat(40), color: "#212121", fontSize: 20 }], /"t".*probably does not fit/],
    ["a dark note", [note("a", 0, 0, { color: "#1a237e" })], /"a".*too dark/],
    ["a pale text", [{ id: "t", kind: "text", x: 0, y: 0, w: 200, h: 30, text: "Hi", color: "#f5f5f5", fontSize: 20 }], /"t".*hard to read/],
    ["an unknown field", [note("a", 0, 0, { colour: "#fff176" })], /"a".*unknown field "colour"/],
    ["runs that do not match", [note("a", 0, 0, { runs: [{ insert: "other" }] })], /"a".*runs/],
  ])("warns about %s", (_, items, message) => expect(warnings(items)).toEqual([expect.stringMatching(message)]));

  it("lets a text lie on a shape, and a Venn diagram's circles only warn", () => {
    const label = { id: "t", kind: "text", x: 20, y: 20, w: 100, h: 30, text: "Hi", color: "#212121", fontSize: 18 };
    expect(warnings([shape("s", 0, 0), label])).toEqual([]);
    expect(warnings([shape("a", 0, 0, { shape: "ellipse" }), shape("b", 100, 0, { shape: "ellipse" })])).toHaveLength(1);
  });

  it("does not mind overlaps in a group or with shapes that only draw something", () => {
    expect(warnings([note("a", 0, 0, { group: "g" }), note("b", 80, 80, { group: "g" })])).toEqual([]);
    expect(warnings([shape("sea", 0, 0, { text: "" }), shape("hull", 90, 50, { text: "" })])).toEqual([]);
  });

  it("measures a text by its letters, not by its box", () => {
    const title = { id: "t", kind: "text", x: 0, y: 0, w: 1800, h: 76, text: "Title", color: "#212121", fontSize: 56 };
    expect(warnings([title, shape("legend", 1500, 0)])).toEqual([]);
  });

  it("cuts a long list after 20 findings and says how many more there are", () => {
    const found = errors(Array.from({ length: 25 }, (_, i) => note(`n${i}`, i * 200, 0, { color: "blue" })));
    expect(found).toHaveLength(21);
    expect(found.at(-1)).toBe("And 5 more.");
  });

  it.each([...boardsIn("templates"), ...boardsIn("templates/de")])("finds nothing in %s", (_, board) => {
    expect(checkBoard(board.name, board.items)).toEqual({ board: { name: board.name, items: board.items }, warnings: [] });
  });

  it.each(boardsIn("guide/public/boards"))("accepts %s", (_, board) => {
    expect(checkBoard(board.name, board.items)).not.toHaveProperty("errors");
  });

  it("finds nothing in the samples of mcp/guide.md", () => {
    const samples = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1]));
    expect(samples.length).toBeGreaterThanOrEqual(2);
    for (const { name, items } of samples) expect(checkBoard(name, items)).toEqual({ board: { name, items }, warnings: [] });
  });

  it("mentions every kind and field in mcp/guide.md, and stays short enough to be read for every board", () => {
    const { image: _image, ...kinds } = ITEM_FIELDS;
    const names = new Set([...Object.keys(kinds), ...Object.values(kinds).flatMap((fields) => Object.keys(fields))]);
    expect([...names].filter((name) => !guide.includes(`\`${name}\``))).toEqual([]);
    expect(Buffer.byteLength(guide)).toBeLessThanOrEqual(12 * 1024);
  });

  it("survives ids such as __proto__ and constructor", () => {
    const items = [note("__proto__", 0, 0), note("constructor", 400, 0), arrow("toString", "__proto__", "constructor")];
    expect(boardOf(checkBoard("Board", items)).items).toEqual(items);
    expect(errors([note("a", 0, 0), arrow("c", "a", "__proto__")])[0]).toMatch(/"__proto__" does not exist/);
    expect(warnings([JSON.parse(`{"__proto__":{"x":1},${JSON.stringify(note("a", 0, 0)).slice(1)}`)])[0]).toMatch(/unknown field "__proto__"/);
  });
});

describe("changeBoard", () => {
  const board = boardOf(checkBoard("Board", [note("a", 0, 0, { angle: 10 }), note("b", 400, 0), note("c", 800, 0), arrow("ab", "a", "b"), arrow("bc", "b", "c")]));
  const ids = (result: CheckResult) => boardOf(result).items.map((item) => item.id);

  it("changes only the named fields", () => {
    const changed = boardOf(changeBoard(board, { update: [{ id: "b", color: "#a5d6a7" }] }));
    expect(changed.items).toEqual(board.items.map((item) => (item.id === "b" ? { ...item, color: "#a5d6a7" } : item)));
  });

  it("removes a field set to null", () => {
    expect(boardOf(changeBoard(board, { update: [{ id: "a", angle: null }] })).items[0]).toEqual(note("a", 0, 0));
  });

  it("removes the arrows of a removed item", () => expect(ids(changeBoard(board, { remove: ["a"] }))).toEqual(["b", "c", "bc"]));

  it("adds on top, after removing, and renames", () => {
    const result = changeBoard(board, { name: "New", remove: ["c"], add: [note("c", 0, 400)] });
    expect(ids(result)).toEqual(["a", "b", "ab", "c"]);
    expect(boardOf(result).name).toBe("New");
  });

  it("refuses to update or remove an unknown id, naming it", () => {
    expect(changeBoard(board, { update: [{ id: "x", color: "#a5d6a7" }], remove: ["y"] })).toEqual({
      errors: ['remove: there is no item "y".', 'update: there is no item "x".'],
    });
  });

  it("refuses to change an item's kind", () => {
    expect(changeBoard(board, { update: [{ id: "a", kind: "text" }] })).toEqual({
      errors: ['update: the kind of "a" cannot change; remove it and add a new item.'],
    });
  });

  it.each([{ update: "x" }, { remove: { a: 1 } }, { add: 5 }, { update: ["x"] }])("refuses changes of the wrong form: %j", (changes) => {
    expect(changeBoard(board, changes as never)).toHaveProperty("errors");
  });
});
