import { expect, it } from "vitest";
import type { Run } from "../board/model";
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
  ["a b", "<b>a</b> <b>b</b>", [B("a"), T(" "), B("b")]],
  ["a b c", "<b>a</b><b> b</b>&nbsp;<b>c</b>", [B("a b"), T(" "), B("c")]],
  ["a\nb", "<p><b>a</b></p>\n<p><b>b</b></p>", [B("a\nb")]],
  ["x y", '<span style="FONT-WEIGHT: 400; font-style: italic !important">x</span> <SPAN STYLE="text-decoration: line-through solid">y</SPAN>', [I("x"), T(" "), X("y")]],
  ["a b c", "<del>a</del> <s>b</s> <strike>c</strike>", [X("a"), T(" "), X("b"), T(" "), X("c")]],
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
  ["x", "x and more", [T("x")]],
  ["A red kite Sunny days", "<b>Sunny</b> days", [T("A red kite "), B("Sunny"), T(" days")]],
  ["Sunny days A red kite", "<b>Sunny</b> days", [B("Sunny"), T(" days A red kite")]],
  ["\t•\tFirst point\n\t•\tSecond point", "<ul><li><b>First</b> point</li><li><i>Second</i> point</li></ul>", [T("\t•\t"), B("First"), T(" point\n\t•\t"), I("Second"), T(" point")]],
  ["Sunny days ahead", "<b>Sunny</b><span style='display:none'><i>secret</i></span> days ahead", [B("Sunny"), T(" days ahead")]],
  ["bold plain bold", "<b>bold</b><b>bold</b>", [B("bold"), T(" plain "), B("bold")]],
  ["nothing in common.", "<b>Quite another text.</b>", undefined],
  [`${"x".repeat(1000)} Sunny days`, "<b>Sunny</b> days", undefined],
  ["x", "x<b", undefined],
])("takes the letters from %j and the formats from %s", (text, html, runs) => {
  expect(pastedRuns(text, html)).toEqual(runs);
});

const COCOA = `<html><head><title></title><style type="text/css">
    p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 12.0px Helvetica}
    span.s1 {text-decoration: line-through}
    span.s2 {text-decoration: underline}
  </style></head><body>
<p class="p1">plain <span class="s1">struck</span> <b>bold</b> <span class="s1"><b>both</b></span> <span class="s2">under</span></p></body></html>`;

it("reads the line through text that Pages and other Mac apps put in a style sheet", () => {
  const both: Run = { insert: "both", attributes: { bold: true, strike: true } };
  expect(pastedRuns("plain struck bold both under", COCOA)).toEqual([T("plain "), X("struck"), T(" "), B("bold"), T(" "), both, T(" under")]);
});

it("leaves the space between two struck words plain where the source does", () => {
  const html = `<style>span.s1 {text-decoration: line-through}</style><p><span class="s1"><b>Das</b></span> <span class="s1"><i>ist</i></span> ein <span class="s1"><b><i>Test</i></b></span>.</p>`;
  expect(pastedRuns("Das ist ein Test.", html)).toEqual([
    { insert: "Das", attributes: { bold: true, strike: true } },
    T(" "),
    { insert: "ist", attributes: { italic: true, strike: true } },
    T(" ein "),
    { insert: "Test", attributes: { bold: true, italic: true, strike: true } },
    T("."),
  ]);
});

it("formats the spaces between many words that are bold one by one, rather than none of the text", () => {
  const words = Array.from({ length: 80 }, () => "word");
  expect(pastedRuns(words.join(" "), words.map((word) => `<b>${word}</b>`).join(" "))).toEqual([B(words.join(" "))]);
});

it.each<[string, string, Run[]]>([
  ["<!-- /* .a {x} */ p.a, LI.b\n{FONT-WEIGHT:bold} -->", "<li class=b>x</li>", [B("x")]],
  [".a {font-style: italic} .b {font-weight: 700}", "<span class='b  a'>x</span>", [{ insert: "x", attributes: { bold: true, italic: true } }]],
  [".a {font-weight: bold}", "<span class=a style='font-weight: normal'>x</span>", [T("x")]],
  ["p.a {font-weight: bold} .b .c {font-weight: bold} .d:hover {font-weight: bold}", "<span class='a b c d'>x</span>", [T("x")]],
  [".constructor {} .a {font-weight", "<span class='constructor __proto__ a'>x</span>", [T("x")]],
])("applies the class rules of the style sheet %j to %s", (css, html, runs) => {
  expect(pastedRuns("x", `<style>${css}</style>${html}`)).toEqual(runs);
});

it("never adds or changes letters, whatever the HTML holds", () => {
  const letters = "aab <b>&";
  let seed = 7;
  const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
  const word = (): string => Array.from({ length: random(30) }, () => letters[random(letters.length)]).join("");
  for (let i = 0; i < 2000; i++) {
    const text = word();
    const runs = pastedRuns(text, `<i>${word()}</i>${text}<b>${word()}</b>`);
    if (runs) expect(runs.map((run) => run.insert).join("")).toBe(text);
  }
});
