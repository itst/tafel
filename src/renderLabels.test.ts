/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createBoxItem, type ConnectorItem, type Item, type Run } from "./model";
import { Renderer } from "./render";
import type { Store } from "./store";

beforeEach(() => {
  // happy-dom has no layout, so every label gets this size
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
});
afterEach(() => vi.restoreAllMocks());

const rect = (id: string, x: number, y: number): Item => ({ ...createBoxItem("rect", { x, y, w: 100, h: 100 }), id });
const from = rect("from", 0, 0);
const to = rect("to", 0, 500);
const connector: ConnectorItem = { id: "line", kind: "connector", from: "from", to: "to", color: "#000000", label: "Label" };

function setup() {
  const renderer = new Renderer(document.createElement("div"));
  const draw = (items: Item[], zoom = 1): void =>
    renderer.render({ items, view: { x: 0, y: 0, zoom }, selection: new Set<string>(), peers: [], concealed: new Set<string>(), covered: new Set<string>(), hiddenFrames: new Set<string>() } as unknown as Store, {});
  const labelY = (): number => {
    const box = renderer.svg.querySelector(".connector-label-box")!;
    return Number(box.getAttribute("y")) + Number(box.getAttribute("height")) / 2;
  };
  return { renderer, draw, labelY };
}

it("moves a label when an item is put on it and back when the item leaves", () => {
  const { draw, labelY } = setup();
  draw([from, to, connector]);
  expect(labelY()).toBe(300);
  draw([from, to, connector, rect("card", 60, 240)]);
  expect(labelY()).toBe(354);
  draw([from, to, connector, rect("card", 900, 240)]);
  expect(labelY()).toBe(300);
});

it("places a label that is being typed, without replacing its element", () => {
  const { renderer, draw, labelY } = setup();
  const { label: _none, ...empty } = connector;
  draw([from, to, empty, rect("card", 60, 240)]);
  const label = renderer.labelOf("line")!;
  renderer.editingId = "line";
  label.textContent = "New";
  renderer.fitLabel("line");
  expect(labelY()).toBe(354);
  draw([from, to, { ...empty, color: "#ff0000" }, rect("card", 60, 240)]);
  expect(renderer.labelOf("line")).toBe(label);
  expect(labelY()).toBe(354);
});

it("draws labels above items, so one without a free spot is still readable", () => {
  const { renderer, draw } = setup();
  draw([from, rect("to", 110, 0), connector]);
  const following = renderer.svg.querySelector('[data-id="to"]')!.compareDocumentPosition(renderer.labelOf("line")!);
  expect(following & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  draw([from, rect("to", 110, 0)]);
  expect(renderer.svg.querySelectorAll('[data-id="line"]')).toHaveLength(0);
});

it("exports labels", () => {
  const { renderer, draw } = setup();
  draw([from, to, connector]);
  expect(renderer.exportSvg({ x: 0, y: 0, w: 100, h: 100 })).toContain(">Label</div>");
});

it("keeps an empty label being edited clear of items, with room for its hint", () => {
  const { renderer, draw, labelY } = setup();
  const { label: _none, ...empty } = connector;
  draw([from, to, empty, rect("card", 60, 240)]);
  expect(labelY()).toBe(300);
  renderer.editingId = "line";
  renderer.fitLabel("line");
  expect(labelY()).toBe(354);
});

it("shows a label at full size while it is edited on a zoomed-out board", () => {
  const { renderer, draw } = setup();
  const transform = (): string | null => renderer.svg.querySelector(".connector-label-box")!.parentElement!.getAttribute("transform");
  draw([from, to, connector], 0.5);
  expect(transform()).toBeNull();
  renderer.editingId = "line";
  draw([from, to, connector], 0.5);
  expect(transform()).toBe("translate(50 300) scale(2) translate(-50 -300)");
  draw([from, to, connector], 2);
  expect(transform()).toBeNull();
  draw([from, to, connector], 0.5);
  renderer.editingId = undefined;
  renderer.refreshLabel("line");
  expect(transform()).toBeNull();
});

const card = (id: string, x: number, y: number): Item => ({ ...createBoxItem("rect", { x, y, w: 100, h: 60 }), id });
// "a" runs down and "b" across, both labelled where they cross, at 450, 330
const crossed = [card("top", 400, 0), card("bottom", 400, 600), card("left", 0, 300), card("right", 800, 300)];
const link = (id: string, from: string, to: string, more: Partial<ConnectorItem> = {}): ConnectorItem => ({ id, kind: "connector", from, to, color: "#000000", label: id, ...more });
const down = link("a", "top", "bottom");
const across = link("b", "left", "right");

function placed() {
  const { renderer, draw } = setup();
  const at = (id: string): [number, number] => {
    const { x, y } = renderer.labelPlace(id)!.middle;
    return [x, y];
  };
  return { renderer, draw, at };
}

it("moves an automatic label out from under another, whatever the stacking order, and back when that one goes", () => {
  const { draw, at } = placed();
  draw([...crossed, down, across]);
  expect(at("a")).toEqual([450, 330]);
  expect(at("b")).toEqual([346, 330]);
  draw([...crossed, across, down]);
  expect([at("a"), at("b")]).toEqual([[450, 330], [346, 330]]);
  draw([...crossed, across, { ...down, label: undefined }]);
  expect(at("b")).toEqual([450, 330]);
  draw([...crossed, across, down]);
  expect(at("b")).toEqual([346, 330]);
  draw([...crossed, across]);
  expect(at("b")).toEqual([450, 330]);
});

it("leaves labels placed by hand where they are and moves automatic ones around them", () => {
  const { draw, at } = placed();
  draw([...crossed, down, { ...across, labelAt: 0.5 }]);
  expect(at("b")).toEqual([450, 330]);
  expect(at("a")).toEqual([450, 306]);
  draw([...crossed, down, across]);
  expect([at("a"), at("b")]).toEqual([[450, 330], [346, 330]]);
});

it("ignores other labels when there is no spot clear of both items and labels", () => {
  const { draw, at } = placed();
  // "b" can only be clear of items around its middle, where "a" is
  draw([...crossed, down, { ...across }, { ...createBoxItem("rect", { x: 100, y: 320, w: 290, h: 20 }), id: "w1" }, { ...createBoxItem("rect", { x: 510, y: 320, w: 290, h: 20 }), id: "w2" }]);
  expect(at("a")).toEqual([450, 330]);
  expect(at("b")).toEqual([450, 330]);
});

it("lets other labels stay while one is dragged and settles them afterwards", () => {
  const { renderer, draw, at } = placed();
  draw([...crossed, down, across]);
  renderer.previewLabel("a", 0.25);
  draw([...crossed, down, across, card("elsewhere", 2000, 2000)]);
  expect(at("b")).toEqual([346, 330]);
  draw([...crossed, { ...down, labelAt: 0.25 }, across]);
  renderer.endLabelPreview();
  expect(at("b")).toEqual([450, 330]);
});

it("lets other labels stay while one is typed and settles them afterwards", () => {
  const { renderer, draw, at } = placed();
  const empty = { ...down, label: undefined };
  draw([...crossed, empty, across]);
  renderer.editingId = "a";
  renderer.labelOf("a")!.textContent = "New";
  renderer.fitLabel("a");
  draw([...crossed, empty, across, card("left2", 340, 900)]);
  expect(at("b")).toEqual([450, 330]);
  draw([...crossed, { ...down, label: "New" }, across]);
  renderer.editingId = undefined;
  renderer.endLabelPreview("a");
  expect(at("b")).toEqual([346, 330]);
});

it("places labels the same whether a board changed step by step or is drawn at once", () => {
  let state = 11;
  const pick = (n: number): number => Math.floor(((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296) * n);
  const step = placed();
  let boxes = Array.from({ length: 12 }, (_, i) => card(`c${i}`, pick(6) * 150, pick(6) * 110));
  let links = Array.from({ length: 14 }, (_, i) => link(`l${i}`, `c${pick(12)}`, `c${pick(12)}`)).filter(({ from, to }) => from !== to);
  for (let round = 0; round < 150; round++) {
    const i = pick(boxes.length);
    const j = pick(links.length);
    const change = pick(4);
    if (change === 0) boxes = boxes.map((b, k) => (k === i ? card(b.id, pick(6) * 150, pick(6) * 110) : b));
    if (change === 1) links = links.map((l, k) => (k === j ? { ...l, label: l.label ? undefined : l.id } : l));
    if (change === 2) links = links.map((l, k) => (k === j ? { ...l, labelAt: l.labelAt === undefined ? pick(10) / 10 : undefined } : l));
    if (change === 3) links = [...links.slice(j), ...links.slice(0, j)];
    const items = [...boxes, ...links];
    step.draw(items);
    const once = placed();
    once.draw(items);
    for (const { id, label } of links) if (label) expect([round, id, step.at(id)]).toEqual([round, id, once.at(id)]);
  }
});

const bold = (insert: string): Run => ({ insert, attributes: { bold: true } });
const note = (text: string, runs?: Run[]): Item => ({ ...createBoxItem("sticky", { x: 600, y: 0, w: 100, h: 100 }, text), id: "note", ...(runs ? { runs } : {}) }) as Item;

it("draws formatted notes and labels, and exports them with their styles", () => {
  const { renderer, draw } = setup();
  draw([from, to, { ...connector, runs: [bold("Label")] }, note("a b", [{ insert: "a " }, bold("b")])]);
  expect(renderer.labelOf("note")!.innerHTML).toBe("a <b>b</b>");
  expect(renderer.labelOf("line")!.innerHTML).toBe("<b>Label</b>");
  const svg = renderer.exportSvg({ x: 0, y: 0, w: 100, h: 100 });
  expect(svg).toContain("a <b>b</b>");
  expect(svg).toContain(".label b {");
});

it("shows an empty last line, but not in a frame's title, which has one line and no formats", () => {
  const { renderer, draw } = setup();
  const frame = { ...createBoxItem("frame", { x: 0, y: 0, w: 100, h: 100 }, "a\n"), id: "frame", runs: [bold("a\n")] } as Item;
  draw([note("a\n"), frame]);
  expect(renderer.labelOf("note")!.innerHTML).toBe("a\n<br>");
  expect(renderer.labelOf("frame")!.innerHTML).toBe("a\n");
});

it("measures a label again when only its formats changed", () => {
  const { renderer, draw } = setup();
  const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  draw([from, to, connector]);
  const measured = width.mock.calls.length;
  draw([from, to, { ...connector, color: "#ff0000" }]);
  expect(width.mock.calls.length).toBe(measured);
  draw([from, to, { ...connector, runs: [bold("Label")] }]);
  expect(width.mock.calls.length).toBeGreaterThan(measured);
  expect(renderer.labelOf("line")!.textContent).toBe("Label");
});

it("puts back the item's formats after an edit that changed nothing", () => {
  const { renderer, draw } = setup();
  draw([note("ab", [bold("ab")])]);
  const label = renderer.labelOf("note")!;
  label.innerHTML = "ab";
  renderer.refreshLabel("note");
  expect(label.innerHTML).toBe("<b>ab</b>");
});
