/** @vitest-environment happy-dom */
import { describe, expect, it } from "vitest";
import { drawLabel, labelNodes, readLabel, readRuns, textRange } from "./labelDom";
import type { Run } from "../board/model";
import { contentOf } from "../board/runs";

const B = (insert: string): Run => ({ insert, attributes: { bold: true } });
const I = (insert: string): Run => ({ insert, attributes: { italic: true } });
const X = (insert: string): Run => ({ insert, attributes: { strike: true } });
const T = (insert: string): Run => ({ insert });
const ALL: Run = { insert: "all", attributes: { bold: true, italic: true, strike: true } };

function label(html = ""): HTMLElement {
  const element = document.createElement("div");
  element.innerHTML = html;
  return element;
}

describe("drawing and reading a label", () => {
  it.each<[string, Run[]]>([
    ["plain text", [T("plain")]],
    ["every format", [B("a"), I("b"), X("c"), T(" "), ALL]],
    ["spaces and empty lines", [T("a  b\n\n c")]],
    ["an empty last line", [T("a\n")]],
    ["formatted empty last lines", [T("a"), B("b\n\n")]],
    ["only a line break", [T("\n")]],
    ["nothing", []],
  ])("keeps %s", (_what, runs) => {
    const element = label("old");
    drawLabel(element, runs);
    expect(readLabel(element)).toEqual(contentOf(runs));
  });

  it("nests the tags in one order and shows an empty last line", () => {
    const element = label();
    drawLabel(element, [ALL, T("\n")]);
    expect(element.innerHTML).toBe("<b><i><s>all</s></i></b>\n<br>");
  });

  it("never takes text for markup", () => {
    const nodes = labelNodes([T("<img src=x>")]);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toBeInstanceOf(Text);
  });
});

describe("reading what browsers make of a label", () => {
  it.each<[string, Run[]]>([
    ["a<div>b</div>", [T("a\nb")]],
    ["<div>a</div><div>b</div>", [T("a\nb")]],
    ["a<br>", [T("a")]],
    ["a<br><br>", [T("a\n")]],
    ["<br>", []],
    ['<span style="font-weight: 700">a</span><strong>b</strong>', [B("ab")]],
    ['<b>a<span style="font-weight: normal">b</span></b>', [B("a"), T("b")]],
    ['<em>a</em><i>b<span style="font-style: normal">c</span></i>', [I("ab"), T("c")]],
    ['<span style="text-decoration: line-through">a</span><del>b</del><strike>c</strike>', [X("abc")]],
    ['<s>a<span style="text-decoration: none">b</span></s>', [X("ab")]],
    ['<u>a</u><span style="color: red">b</span>', [T("ab")]],
  ])("reads %s", (html, runs) => {
    expect(readLabel(label(html))).toEqual(contentOf(runs));
  });

  it("counts every line break when reading as is", () => {
    expect(readRuns(label("a<br><b>b</b><br>"))).toEqual([T("a\n"), B("b"), T("\n")]);
  });
});

describe("line breaks made of blocks", () => {
  it("have a format only if the text on both sides has it", () => {
    expect(readRuns(label("<b>a</b><div><b><br></b></div><div><b>b</b></div>"))).toEqual([{ insert: "a\n\nb", attributes: { bold: true } }]);
    expect(readRuns(label("<b>a</b><div>b</div>"))).toEqual([{ insert: "a", attributes: { bold: true } }, { insert: "\nb" }]);
  });
});

describe("textRange", () => {
  it.each<[string, number, number, string]>([
    ["a<b>bc</b>d", 1, 3, "bc"],
    ["a<br>b", 2, 3, "b"],
    ["a<div>b</div><div><br></div><div>cd</div>", 2, 3, "b"],
    ["a<div>b</div><div><br></div><div>cd</div>", 6, 7, "d"],
    ["a\nb", 0, 3, "a\nb"],
  ])("finds characters of %s as readRuns counts them, %i to %i", (html, from, to, text) => {
    expect(textRange(label(html), from, to)?.toString()).toBe(text);
  });

  it("finds nothing past the end", () => {
    expect(textRange(label("a"), 1, 2)).toBeUndefined();
  });
});
