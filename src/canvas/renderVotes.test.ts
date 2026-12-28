/** @vitest-environment happy-dom */
import { afterEach, expect, it, vi } from "vitest";
import { draw } from "../../test/draw";
import { createBoxItem } from "../board/model";
import { Renderer } from "./render";

afterEach(() => vi.restoreAllMocks());

const [first, second] = [0, 300].map((x) => createBoxItem("sticky", { x, y: 0, w: 100, h: 100 }));

/** The parts of each vote control after `own` votes, with `left` more to give, drawn for a finger or a mouse. */
function controls(coarse: boolean, own: Record<string, number>, left: number, open?: string): string[][] {
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: coarse } as MediaQueryList);
  const renderer = new Renderer(document.createElement("div"));
  draw(renderer, { items: [first, second] });
  renderer.setVotes({ round: { votable: new Set([first.id, second.id]), own, left, open } });
  return [...renderer.voteControlLayer.children].map((control) => [...control.querySelectorAll("[class^=vote-]")].map((part) => part.getAttribute("class")!));
}

it("shows a mouse − and + on every item with votes", () => {
  expect(controls(false, { [first.id]: 1, [second.id]: 1 }, 1)).toEqual([["vote-remove", "vote-add"], ["vote-remove", "vote-add"]]);
});

it("shows a finger − and + on the open item only, above the others", () => {
  expect(controls(true, { [first.id]: 1, [second.id]: 1 }, 1, first.id)).toEqual([["vote-own"], ["vote-remove", "vote-add"]]);
  expect(controls(true, { [second.id]: 1 }, 1, first.id)).toEqual([["vote-own"], ["vote-add"]]);
});
