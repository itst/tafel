/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { draw } from "../../test/draw";
import { createBoxItem, type Item } from "../board/model";
import { Renderer } from "./render";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
});
afterEach(() => vi.restoreAllMocks());

const frame = createBoxItem("frame", { x: 100, y: 50, w: 600, h: 400 }, "Step 2");
const items: Item[] = [frame];

function setup() {
  const renderer = new Renderer(document.createElement("div"));
  draw(renderer, { items });
  renderer.setStepButton({ frame: frame.id, count: 12 });
  const buttons = (): Element[] => [...renderer.svg.querySelectorAll("[data-step-button]")];
  const transform = (): string => buttons()[0].getAttribute("transform")!;
  return { renderer, buttons, transform };
}

it("draws one button on its frame and takes it away", () => {
  const { renderer, buttons } = setup();
  expect(buttons()).toHaveLength(1);
  expect(buttons()[0].getAttribute("data-step-button")).toBe(frame.id);
  expect(buttons()[0].querySelector("text")!.textContent).toBe("Copy 12 stickies →");
  expect(buttons()[0].getAttribute("aria-label")).toBe("Copy stickies to next step");
  expect(buttons()[0].querySelector("title")!.textContent).toBe("Copy stickies to next step");
  renderer.setStepButton({ frame: frame.id, count: 1 });
  expect(buttons()[0].querySelector("text")!.textContent).toBe("Copy 1 sticky →");
  renderer.setStepButton(undefined);
  expect(buttons()).toHaveLength(0);
});

it("follows its frame and goes with it", () => {
  const { renderer, buttons, transform } = setup();
  expect(transform()).toContain("translate(700 50)");
  draw(renderer, { items: [{ ...frame, x: 200, y: 80 }] });
  expect(transform()).toContain("translate(800 80)");
  draw(renderer, { items: [] });
  expect(buttons()).toHaveLength(0);
});

it("keeps its size on the screen, shrinks to an arrow and goes when its frame gets small", () => {
  const { renderer, buttons, transform } = setup();
  const zoomed = (zoom: number): void => draw(renderer, { items, view: { x: 0, y: 0, zoom } });
  zoomed(0.5);
  expect(transform()).toContain("scale(2)");
  expect(buttons()[0].querySelector("text")!.textContent).toBe("Copy 12 stickies →");
  zoomed(0.25);
  expect(buttons()[0].querySelector("text")!.textContent).toBe("→");
  zoomed(0.1);
  expect(buttons()).toHaveLength(0);
});

it("stands above the frame, also where the title line is lower than the button", () => {
  const { renderer, buttons } = setup();
  for (const zoom of [2, 1, 0.5, 0.25]) {
    draw(renderer, { items, view: { x: 0, y: 0, zoom } });
    const body = buttons()[0].querySelector("rect")!;
    expect(Number(body.getAttribute("y")) + Number(body.getAttribute("height"))).toBeLessThanOrEqual(0);
  }
});

it("is not redrawn by a pan", () => {
  const { renderer, buttons } = setup();
  const [before] = buttons();
  draw(renderer, { items, view: { x: 50, y: 60, zoom: 1 } });
  expect(buttons()[0]).toBe(before);
});

it("is in no export", () => {
  const { renderer } = setup();
  expect(renderer.exportSvg({ x: 0, y: 0, w: 1000, h: 500 })).not.toContain("data-step-button");
});
