import { describe, expect, it } from "vitest";
import { clipboardContent, itemsFromHtml, itemsFromJson } from "./clipboard";
import { createBoxItem, type Item } from "./model";

const note = (text: string): Item => createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }, text);
const connector: Item = { id: "c", kind: "connector", from: "a", to: "b", color: "#000000" };

describe("clipboardContent / itemsFromHtml", () => {
  it("round-trips items with non-ASCII text", () => {
    const items = [note("Größe 😀 <b>")];
    expect(itemsFromHtml(clipboardContent(items).html)).toBe(JSON.stringify(items));
  });

  it("gives other apps one paragraph or line per item with text", () => {
    const { html, text } = clipboardContent([note("A"), connector, note("B\nC")]);
    expect(html).toContain("<p>A</p><p>B<br>C</p>");
    expect(text).toBe("A\nB\nC");
  });

  it("escapes the visible text", () => {
    expect(clipboardContent([note(`<a href="x">&`)]).html).toContain("&lt;a href=&quot;x&quot;&gt;&amp;");
  });

  it("finds the marker inside HTML a browser wrapped around it", () => {
    const html = `<meta charset="utf-8">${clipboardContent([note("x")]).html}`;
    expect(itemsFromHtml(html)).toBeDefined();
  });

  it("returns undefined for other HTML or broken data", () => {
    expect(itemsFromHtml("<p>hello</p>")).toBeUndefined();
    expect(itemsFromHtml('<span data-tafel="%%%"></span>')).toBeUndefined();
    expect(itemsFromHtml('<span data-tafel="a"></span>')).toBeUndefined();
  });
});

describe("itemsFromJson", () => {
  it("keeps only valid items of a JSON array", () => {
    const valid = note("x");
    expect(itemsFromJson(JSON.stringify([valid, { kind: "sticky" }, 5]))).toEqual([valid]);
  });

  it("returns nothing for broken JSON or other values", () => {
    expect(itemsFromJson("{")).toEqual([]);
    expect(itemsFromJson('{"a":1}')).toEqual([]);
  });
});
