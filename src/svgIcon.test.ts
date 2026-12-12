import { expect, it } from "vitest";
import { MAX_ICON_PATH, MAX_ICON_PATHS, readIcon, sizedSvg } from "./svgIcon";

const svg = (body: string, attrs = 'viewBox="0 0 100 100"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;
const SQUARE = "M0 0h10v10z";

it("reads a Noun Project style file", () => {
  const source = `<?xml version="1.0" encoding="UTF-8"?>\n<svg width="1200pt" height="1200pt" version="1.1" viewBox="0 0 1200 1200" xmlns="http://www.w3.org/2000/svg">\n <g fill="#04f258">\n  <path d="${SQUARE}"/>\n  <path d="m5 5h2v2z" fill-rule="evenodd"/>\n </g>\n</svg>`;
  expect(readIcon(source)).toEqual({ path: SQUARE, evenOddPath: "m5 5h2v2z", color: "#04f258", viewBox: { x: 0, y: 0, w: 1200, h: 1200 } });
});

it("is black without a fill and expands short colors", () => {
  expect(readIcon(svg(`<path d="${SQUARE}"/>`))?.color).toBe("#000000");
  expect(readIcon(svg(`<path fill="currentColor" d="${SQUARE}"/>`))?.color).toBe("#000000");
  expect(readIcon(svg(`<path fill="#F0a" d="${SQUARE}"/>`))?.color).toBe("#ff00aa");
});

it("skips invisible background paths", () => {
  expect(readIcon(svg(`<path d="M0 0h24v24H0z" fill="none"/><path d="${SQUARE}"/>`))?.path).toBe(SQUARE);
});

it("keeps path data broken over lines as one path, and separate paths apart", () => {
  expect(readIcon(svg(`<path d="M0 0\n\th10\n v10z"/><path d="${SQUARE}"/>`))?.path).toBe(`M0 0 h10 v10z\n${SQUARE}`);
});

it("takes the view box from width and height, ignoring percentages", () => {
  expect(readIcon(svg(`<path d="${SQUARE}"/>`, 'width="20px" height="10"'))?.viewBox).toEqual({ x: 0, y: 0, w: 20, h: 10 });
  expect(readIcon(svg(`<path d="${SQUARE}"/>`, 'width="100%" height="100%"'))?.viewBox).toBeUndefined();
});

it.each([
  ["two colors", `<path fill="#ff0000" d="${SQUARE}"/><path d="${SQUARE}"/>`],
  ["a gradient", `<path fill="url(#a)" d="${SQUARE}"/>`],
  ["a named color", `<path fill="red" d="${SQUARE}"/>`],
  ["a transform", `<g transform="scale(2)"><path d="${SQUARE}"/></g>`],
  ["a style", `<path style="fill:red" d="${SQUARE}"/>`],
  ["opacity", `<path opacity=".5" d="${SQUARE}"/>`],
  ["a stroke", `<path stroke="#000000" d="${SQUARE}"/>`],
  ["an event handler", `<path onload="alert(1)" d="${SQUARE}"/>`],
  ["a script", `<script>alert(1)</script><path d="${SQUARE}"/>`],
  ["other shapes", `<circle r="5"/><path d="${SQUARE}"/>`],
  ["text", `<text>Created by</text><path d="${SQUARE}"/>`],
  ["loose text", `hello<path d="${SQUARE}"/>`],
  ["an entity in path data", `<path d="&#77;0 0h1"/>`],
  ["foreign characters in path data", `<path d="M0 0 url(x)"/>`],
  ["path data without a start", `<path d="h10v10z"/>`],
  ["a repeated attribute", `<path d="${SQUARE}" d="${SQUARE}"/>`],
  ["an unclosed group", `<g><path d="${SQUARE}"/>`],
  ["nothing visible", `<path fill="none" d="${SQUARE}"/>`],
  ["nothing at all", ""],
])("declines %s", (_, body) => expect(readIcon(svg(body))).toBeUndefined());
it("declines what is not a lone svg element", () => {
  const icon = svg(`<path d="${SQUARE}"/>`);
  for (const source of ["", "plain text", "<html></html>", icon + icon, icon.slice(0, -6), `<!DOCTYPE svg [<!ENTITY a "b">]>${icon}`])
    expect(readIcon(source)).toBeUndefined();
});

it("declines oversized drawings", () => {
  expect(readIcon(svg(`<path d="M0 0${" h1".repeat(MAX_ICON_PATH / 3)}"/>`))).toBeUndefined();
  expect(readIcon(svg(`<path d="${SQUARE}"/>`.repeat(MAX_ICON_PATHS + 1)))).toBeUndefined();
  expect(readIcon(svg(`<path d="${SQUARE}"/>`.repeat(MAX_ICON_PATHS) + `<path fill-rule="evenodd" d="${SQUARE}"/>`))).toBeUndefined();
});

it("sizes the root element by its view box or its own size", () => {
  expect(sizedSvg('<svg viewBox="0 0 10 20"><rect width="3"/></svg>', 1024)).toBe('<svg viewBox="0 0 10 20" width="512" height="1024"><rect width="3"/></svg>');
  expect(sizedSvg('<svg width="20" height="10"/>', 1024)).toBe('<svg viewBox="0 0 20 10" width="1024" height="512"/>');
  expect(sizedSvg("<svg/>", 1024)).toBeUndefined();
  expect(sizedSvg("plain text", 1024)).toBeUndefined();
});
