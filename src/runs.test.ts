import { describe, expect, it } from "vitest";
import { createBoxItem, createConnector, type ConnectorItem, type Item, type Run, type StickyItem } from "./model";
import { allHave, contentOf, formatAll, normalizeRuns, runsOf, sameContent, withContent } from "./runs";

const B = (insert: string): Run => ({ insert, attributes: { bold: true } });
const box = { x: 0, y: 0, w: 100, h: 100 };
const note = { ...createBoxItem("sticky", box, "ab"), runs: [B("a"), { insert: "b" }] } as StickyItem;
const connector: ConnectorItem = { ...createConnector("a", "b"), label: "ab", runs: [B("ab")] };

describe("normalizeRuns", () => {
  it("merges equal neighbors and drops empty runs and false formats", () => {
    const runs = [{ insert: "a", attributes: { bold: true } }, { insert: "" }, B("b"), { insert: "c", attributes: { bold: false } }];
    expect(normalizeRuns(runs)).toEqual([B("ab"), { insert: "c" }]);
  });

  it("leaves the runs it is given alone", () => {
    const runs = [B("a"), B("b")];
    normalizeRuns(runs);
    expect(runs).toEqual([B("a"), B("b")]);
  });
});

describe("contentOf", () => {
  it("has runs only when something is formatted", () => {
    expect(contentOf([{ insert: "a" }])).toEqual({ text: "a" });
    expect(contentOf([])).toEqual({ text: "" });
    expect(contentOf([B("a"), { insert: "b" }])).toEqual({ text: "ab", runs: [B("a"), { insert: "b" }] });
  });
});

describe("runsOf", () => {
  it("gives the runs that match the text", () => {
    expect(runsOf(note)).toEqual(note.runs);
    expect(runsOf(connector)).toEqual([B("ab")]);
  });

  it("gives plain text when the runs are missing or belong to another text", () => {
    expect(runsOf({ ...note, text: "abc" })).toEqual([{ insert: "abc" }]);
    expect(runsOf({ ...note, runs: undefined })).toEqual([{ insert: "ab" }]);
    expect(runsOf({ ...connector, label: "other" })).toEqual([{ insert: "other" }]);
  });

  it("is empty without text", () => {
    expect(runsOf({ ...note, text: "", runs: undefined })).toEqual([]);
    expect(runsOf(createConnector("a", "b"))).toEqual([]);
    expect(runsOf({ id: "i", kind: "image", ...box, src: "" })).toEqual([]);
  });

  it("keeps frames plain and leaves out formats it does not know", () => {
    expect(runsOf({ ...createBoxItem("frame", box, "ab"), runs: [B("ab")] } as Item)).toEqual([{ insert: "ab" }]);
    const later = [{ insert: "a", attributes: { underline: true } }, { insert: "b" }] as Run[];
    expect(runsOf({ ...note, runs: later })).toEqual([{ insert: "ab" }]);
  });
});

describe("withContent", () => {
  it("sets text and runs, and drops old runs when the new content is plain", () => {
    expect(withContent(note, { text: "c", runs: [B("c")] })).toEqual({ ...note, text: "c", runs: [B("c")] });
    expect("runs" in withContent(note, { text: "ab" })).toBe(false);
  });

  it("sets a connector's label", () => {
    const { runs: _runs, ...plain } = connector;
    expect(withContent(connector, { text: "c" })).toEqual({ ...plain, label: "c" });
  });
});

it("compares content by text and formats", () => {
  expect(sameContent({ text: "a" }, { text: "a" })).toBe(true);
  expect(sameContent({ text: "a", runs: [B("a")] }, { text: "a", runs: [B("a")] })).toBe(true);
  expect(sameContent({ text: "a", runs: [B("a")] }, { text: "a" })).toBe(false);
  expect(sameContent({ text: "a" }, { text: "b" })).toBe(false);
});

it("formats a whole label and takes the format off again", () => {
  expect(formatAll([{ insert: "a" }, B("b")], "bold", true)).toEqual([B("ab")]);
  expect(formatAll([B("a")], "bold", false)).toEqual([{ insert: "a" }]);
  expect(formatAll([B("a")], "strike", true)).toEqual([{ insert: "a", attributes: { bold: true, strike: true } }]);
  expect(allHave([B("a"), { insert: "b" }], "bold")).toBe(false);
  expect(allHave([B("a")], "bold")).toBe(true);
  expect(allHave([], "bold")).toBe(false);
});
