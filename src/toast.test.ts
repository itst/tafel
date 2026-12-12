/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createToast, TOAST_DURATION_MS } from "./toast";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const setup = () => {
  const element = Object.assign(document.createElement("div"), { hidden: true });
  return { element, show: createToast(element) };
};

it("shows a message for a while", () => {
  const { element, show } = setup();
  show("saved");
  expect([element.textContent, element.hidden]).toEqual(["saved", false]);
  vi.advanceTimersByTime(TOAST_DURATION_MS);
  expect(element.hidden).toBe(true);
});

it("shows messages that arrive together in one toast, each on its own line and with its own time", () => {
  const { element, show } = setup();
  show("a.tiff: not supported");
  show("b.svg: broken");
  expect(element.textContent).toBe("a.tiff: not supported\nb.svg: broken");
  vi.advanceTimersByTime(2 * TOAST_DURATION_MS - 1);
  expect(element.hidden).toBe(false);
  vi.advanceTimersByTime(1);
  expect(element.hidden).toBe(true);
});

it("replaces an earlier message with a later one", () => {
  const { element, show } = setup();
  show("first");
  vi.advanceTimersByTime(100);
  show("second");
  expect(element.textContent).toBe("second");
});
