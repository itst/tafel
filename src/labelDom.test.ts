/** @vitest-environment happy-dom */
import { describe, expect, it } from "vitest";
import { drawLabel, labelNodes, pastedRuns, readLabel, readRuns } from "./labelDom";
import type { Run } from "./model";
import { contentOf } from "./runs";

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

describe("pastedRuns", () => {
  it.each<[string, string, Run[] | undefined]>([
    ["one two", "<p style='color:red'>one <em>two</em></p>", [T("one "), I("two")]],
    ["a\n\nb", "<p>a</p><p><b>b</b></p>", [T("a\n\n"), B("b")]],
    ["Doc text", "<b style='font-weight:normal'><span style='font-weight:700'>Doc</span> text</b>", [B("Doc"), T(" text")]],
    ["two words", "<b>two words</b>", [B("two words")]],
    ["a b", "<b>a</b> <b>b</b>", [B("a b")]],
    ["x", "<style>x</style><title>x</title>x", [T("x")]],
    ["<b>x</b>", "&lt;b&gt;x&lt;/b&gt;", [T("<b>x</b>")]],
    ["😀 a", "<b>😀</b> a", [B("😀"), T(" a")]],
    ["1. x", "<ol><li>x</li></ol>", undefined],
    ["x", "x and more", undefined],
  ])("takes the letters from %j and the formats from %s", (text, html, runs) => {
    expect(pastedRuns(text, html)).toEqual(runs);
  });
});
