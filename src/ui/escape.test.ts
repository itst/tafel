/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closesOnEscape, type EscapeLayer } from "./escape";

const layers: EscapeLayer[] = [];
const board = vi.fn();

const opened = (close: () => void, element?: HTMLElement): EscapeLayer => {
  const layer = closesOnEscape(close, element);
  layers.push(layer);
  layer.set(true);
  return layer;
};

const press = (key: string): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event;
};

beforeEach(() => window.addEventListener("keydown", board));

afterEach(() => {
  window.removeEventListener("keydown", board);
  board.mockClear();
  for (const layer of layers.splice(0)) layer.set(false);
  document.body.replaceChildren();
});

describe("closesOnEscape", () => {
  it("closes what was opened last, one thing per press, and then leaves Escape to the board", () => {
    const closed: string[] = [];
    opened(() => closed.push("menu"));
    opened(() => closed.push("panel"));
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(closed).toEqual(["panel"]);
    press("Escape");
    expect(closed).toEqual(["panel", "menu"]);
    expect(board).not.toHaveBeenCalled();
    press("Escape");
    expect(board).toHaveBeenCalledOnce();
  });

  it("forgets what closed in another way", () => {
    const close = vi.fn();
    opened(close).set(false);
    press("Escape");
    expect(close).not.toHaveBeenCalled();
    expect(board).toHaveBeenCalledOnce();
  });

  it("passes over what is hidden with the bar around it", () => {
    const bar = document.createElement("div");
    const panel = bar.appendChild(document.createElement("div"));
    document.body.append(bar);
    const close = vi.fn();
    opened(close, panel);
    bar.hidden = true;
    press("Escape");
    expect(close).not.toHaveBeenCalled();
    expect(board).toHaveBeenCalledOnce();
  });

  it("leaves other keys, and Escape in a dialog, alone", () => {
    const close = vi.fn();
    opened(close);
    press("a");
    const dialog = document.body.appendChild(document.createElement("dialog"));
    dialog.setAttribute("open", "");
    press("Escape");
    expect(close).not.toHaveBeenCalled();
  });
});
