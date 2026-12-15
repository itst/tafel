import { expect, it } from "vitest";
import type { Run } from "./model";
import { pastedRuns } from "./pastedHtml";

const B = (insert: string): Run => ({ insert, attributes: { bold: true } });
const I = (insert: string): Run => ({ insert, attributes: { italic: true } });
const X = (insert: string): Run => ({ insert, attributes: { strike: true } });
const T = (insert: string): Run => ({ insert });

it.each<[string, string, Run[] | undefined]>([
  ["one two", "<p style='color:red'>one <em>two</em></p>", [T("one "), I("two")]],
  ["a\n\nb", "<p>a</p><p><b>b</b></p>", [T("a\n\n"), B("b")]],
  ["Doc text", "<b style='font-weight:normal'><span style='font-weight:700'>Doc</span> text</b>", [B("Doc"), T(" text")]],
  ["two words", "<b>two words</b>", [B("two words")]],
  ["a b", "<b>a</b> <b>b</b>", [B("a b")]],
  ["x y", '<span style="FONT-WEIGHT: 400; font-style: italic !important">x</span> <SPAN STYLE="text-decoration: line-through solid">y</SPAN>', [I("x"), T(" "), X("y")]],
  ["a b c", "<del>a</del> <s>b</s> <strike>c</strike>", [X("a b c")]],
  ["x", "<html><head><style>x { }</style><title>x</title></head><body><!--StartFragment-->x<!-- <b>y</b> --></body></html>", [T("x")]],
  ["x", "<script>if (a < b) '</b>'</script>x", [T("x")]],
  ['<b>x</b> & "y"', "&lt;b&gt;x&lt;/b&gt; &amp;&nbsp;&quot;<i>y</i>&#34;", [T('<b>x</b> & "'), I("y"), T('"')]],
  ["😀 é", "<b>&#x1F600;</b> &#233;", [B("😀"), T(" é")]],
  ["ab", '<img alt="1 > 0" src=x><br/><b title=\'">\'>a</b>b', [B("a"), T("b")]],
  ["ab", "<b>a</i></b>b</p>", [B("a"), T("b")]],
  ["a < b", "a < <b>b</b>", [T("a < "), B("b")]],
  ["abc", "<span style='font-style: inherit; font-weight: initial'>abc</span>", [T("abc")]],
  ["abc", "<b><span style='font-weight: inherit'>a</span><span style='font-weight: lighter'>b</span></b><i style='font-style: oblique 10deg'>c</i>", [B("a"), T("b"), I("c")]],
  ["x", `${"<b>".repeat(1000)}x`, undefined],
  ["1. x", "<ol><li>x</li></ol>", undefined],
  ["x", "x and more", undefined],
  ["x", "x<b", undefined],
])("takes the letters from %j and the formats from %s", (text, html, runs) => {
  expect(pastedRuns(text, html)).toEqual(runs);
});
