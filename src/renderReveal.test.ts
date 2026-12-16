/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createBoxItem, createConnector, type Item } from "./model";
import { Renderer } from "./render";
import type { Store } from "./store";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
});
afterEach(() => vi.restoreAllMocks());

const frame = createBoxItem("frame", { x: 0, y: 0, w: 600, h: 400 }, "Step 2");
const inside = createBoxItem("sticky", { x: 20, y: 20, w: 100, h: 100 }, "in");
const outside = createBoxItem("sticky", { x: 800, y: 20, w: 100, h: 100 }, "out");
const link = { ...createConnector(inside.id, outside.id), label: "why" };
const items: Item[] = [frame, inside, outside, link];
const NONE: ReadonlySet<string> = new Set();

function setup() {
  const renderer = new Renderer(document.createElement("div"));
  const draw = (session: { concealed?: ReadonlySet<string>; covered?: ReadonlySet<string>; hiddenFrames?: ReadonlySet<string> }, drawn = items): void =>
    renderer.render(
      { items: drawn, view: { x: 0, y: 0, zoom: 1 }, selection: new Set<string>(), peers: [], concealed: NONE, covered: NONE, hiddenFrames: NONE, ...session } as unknown as Store,
      {},
    );
  const nodes = (id: string): Element[] => [...renderer.svg.querySelectorAll(`[data-id="${id}"]`)];
  const note = (): string | undefined => renderer.svg.querySelector(`[data-id="${frame.id}"] .frame-note`)?.textContent ?? undefined;
  return { renderer, draw, nodes, note };
}

const guided = { concealed: new Set([inside.id, link.id]), covered: new Set([frame.id]), hiddenFrames: new Set([frame.id]) };

it("hides concealed items with their labels and covers the frame for a guided person", () => {
  const { draw, nodes, note } = setup();
  draw(guided);
  expect(nodes(inside.id).every((el) => el.classList.contains("concealed"))).toBe(true);
  expect(nodes(link.id).length).toBe(2);
  expect(nodes(link.id).every((el) => el.classList.contains("concealed"))).toBe(true);
  expect(nodes(outside.id)[0].classList.contains("concealed")).toBe(false);
  expect(nodes(frame.id)[0].classList.contains("covered")).toBe(true);
  expect(note()).toBe("Hidden for now");
});

it("shows a moderator everything, with a note on the hidden frame", () => {
  const { draw, nodes, note } = setup();
  draw({ hiddenFrames: new Set([frame.id]) });
  expect(nodes(inside.id)[0].classList.contains("concealed")).toBe(false);
  expect(nodes(frame.id)[0].classList.contains("covered")).toBe(false);
  expect(note()).toBe("Hidden from participants");
});

it("shows everything again once the frame is revealed", () => {
  const { draw, nodes, note } = setup();
  draw(guided);
  draw({});
  expect(nodes(inside.id)[0].classList.contains("concealed")).toBe(false);
  expect(nodes(frame.id)[0].classList.contains("covered")).toBe(false);
  expect(note()).toBeUndefined();
});

it("keeps an item concealed when it is redrawn", () => {
  const { draw, nodes } = setup();
  draw(guided);
  const moved = { ...inside, x: 40 };
  draw({ ...guided }, [frame, moved, outside, link]);
  expect(nodes(inside.id)[0].classList.contains("concealed")).toBe(true);
});

it("leaves concealed items out of an export", () => {
  const { renderer, draw } = setup();
  draw(guided);
  const svg = renderer.exportSvg({ x: 0, y: 0, w: 1000, h: 500 });
  expect(svg).not.toContain(">in<");
  expect(svg).toContain("Hidden for now");
  expect(svg).toContain(">out<");
});

it("leaves the votes of concealed items out of an export, as on the board", () => {
  const { renderer, draw } = setup();
  draw(guided);
  renderer.setVotes({ result: { round: "r", endedAt: 1, totals: { [inside.id]: 7, [outside.id]: 3 } } });
  const badges = (svg: string): (string | undefined)[] => [...svg.matchAll(/data-vote-badge="([^"]+)"/g)].map((match) => match[1]);
  expect(badges(renderer.exportSvg({ x: 0, y: 0, w: 1000, h: 500 }))).toEqual([outside.id]);
  draw({});
  expect(badges(renderer.exportSvg({ x: 0, y: 0, w: 1000, h: 500 }))).toEqual([inside.id, outside.id]);
});
