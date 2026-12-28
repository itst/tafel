import { checkBoard } from "../server/boardChecks.ts";
import { expect, it } from "vitest";
import { selectionText } from "./board/boardText";
import { expandGroups } from "./board/groups";
import { createBoxItem, type Box, type BoxItem, type Point } from "./board/model";
import { routeOrthogonal } from "./connectors/route";
import { pastedRuns } from "./canvas/pastedHtml";

const b = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const segments = (points: Point[]): [Point, Point][] => points.slice(1).map((q, i) => [points[i], q]);
const sticky = (id: string, x = 0, y = 0): BoxItem => ({ ...createBoxItem("sticky", { x, y, w: 100, h: 100 }), id });

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

it("routes 50 connectors among 200 boxes in under 1000 ms", () => {
  const random = seeded(7);
  const boxes = Array.from({ length: 200 }, () => b(Math.round(random() * 4000), Math.round(random() * 3000), 100, 100));
  const started = performance.now();
  for (let i = 0; i < 50; i++) {
    const from = boxes[i];
    const to = boxes[(i * 7 + 13) % 200];
    if (from === to) continue;
    routeOrthogonal(from, to, boxes.filter((box) => box !== from && box !== to));
  }
  expect(performance.now() - started).toBeLessThan(1000);
});

it("routes across a 1000-item board quickly", () => {
  const random = seeded(11);
  const boxes = Array.from({ length: 1000 }, () => b(Math.round(random() * 8000), Math.round(random() * 6000), 100, 100));
  const started = performance.now();
  const points = routeOrthogonal(b(-500, -500, 100, 100), b(8600, 6600, 100, 100), boxes);
  expect(performance.now() - started).toBeLessThan(100);
  expect(segments(points).every(([p, q]) => p.x === q.x || p.y === q.y)).toBe(true);
});

it("expands a 5000-member group in under 50 ms", () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({ ...sticky(`n${i}`, i * 10, 0), group: "g" }));
  const started = performance.now();
  expect(expandGroups(items, ["n0"]).size).toBe(5000);
  expect(performance.now() - started).toBeLessThan(50);
});

it("reads large broken HTML from the clipboard quickly", () => {
  const html = "<p a='".repeat(100_000) + "<".repeat(100_000);
  const start = performance.now();
  expect(pastedRuns("x", html)).toBeUndefined();
  expect(pastedRuns("x", `${"<a>".repeat(20_000)}x${"</i>".repeat(20_000)}`)).toBeUndefined();
  expect(performance.now() - start).toBeLessThan(1000);
});

it("gives up quickly on HTML made to be hard to match with its plain text", () => {
  const hostile: [string, string][] = [
    ["aaab".repeat(5000), "aaac".repeat(5000)],
    ["a".repeat(20_000), `${"a".repeat(3)}b`.repeat(5000)],
    [`abcd${"x".repeat(150)}`.repeat(130), `abcd${"y".repeat(150)}`.repeat(130)],
    ["ab".repeat(10_000), `<b>${"ba".repeat(100_000)}</b>`],
  ];
  const start = performance.now();
  for (const [text, html] of hostile) pastedRuns(text, html);
  expect(performance.now() - start).toBeLessThan(500);
});

it("reads large style sheets made to be slow in under 500 ms", () => {
  const sheets = ["/*".repeat(100_000), "{".repeat(200_000), ".a,".repeat(60_000) + "{font-weight:bold}", ".a{font-weight:bold}".repeat(10_000), `.${"a".repeat(200_000)}`, " ".repeat(200_000)];
  const start = performance.now();
  for (const sheet of sheets) pastedRuns("x", `<style>${sheet}</style><b class="${"a ".repeat(50_000)}">x</b>`);
  expect(performance.now() - start).toBeLessThan(500);
});

it("checks an assistant's board made to be slow in under 250 ms", () => {
  const board = (make: (i: number) => object) => Array.from({ length: 1000 }, (_, i) => ({ id: `n${i}`, x: i % 7, y: i % 5, fontSize: 18, ...make(i) }));
  const text = (letters: number) => ({ kind: "text", w: 160, h: 40, text: "word ".repeat(letters / 5), color: "#222222" });
  const shape = { kind: "shape", shape: "rect", w: 900, h: 90_000, text: "", color: "#ffffff" };
  const boards = [board((i) => (i < 12 ? text(9500) : shape)), board((i) => (i % 2 ? text(200) : shape)), board(() => ({ ...text(100), kind: "sticky", h: 160 }))];
  for (const items of boards) {
    const start = performance.now();
    expect(checkBoard("Slow", items)).toHaveProperty("warnings");
    expect(performance.now() - start).toBeLessThan(250);
  }
});

it("turns a full board of 5000 notes into text in under 1500 ms", () => {
  const random = seeded(5);
  const items = Array.from({ length: 5000 }, (_, i) => ({ ...sticky(`n${i}`, Math.round(random() * 20000), Math.round(random() * 20000)), text: `Idea ${i}` }));
  const started = performance.now();
  expect(selectionText(items, new Set(items.map(({ id }) => id)), []).text.match(/Idea/g)).toHaveLength(5000);
  const took = performance.now() - started;
  expect(took).toBeLessThan(1500);
});
