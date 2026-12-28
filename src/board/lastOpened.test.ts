/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardInfo } from "./db";
import { byLastOpened, forgetOpened, rememberOpened } from "./lastOpened";

const board = (id: string, updatedAt: number): BoardInfo => ({ id, name: id, view: { x: 0, y: 0, zoom: 1 }, updatedAt });
const order = (...boards: BoardInfo[]): string[] => byLastOpened(boards).map(({ id }) => id);

describe("byLastOpened", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("puts the board opened last first, whatever changed since", () => {
    vi.setSystemTime(1000);
    rememberOpened("a");
    vi.setSystemTime(2000);
    rememberOpened("b");
    expect(order(board("a", 5000), board("b", 10))).toEqual(["b", "a"]);
  });

  it("goes by the last change for a board never opened since this is remembered", () => {
    vi.setSystemTime(1000);
    rememberOpened("a");
    expect(order(board("old", 500), board("a", 1), board("new", 1500))).toEqual(["new", "a", "old"]);
    forgetOpened("a");
    expect(order(board("old", 500), board("a", 1))).toEqual(["old", "a"]);
  });

  it("goes by name for boards of the same moment", () => {
    expect(order(board("b", 1), board("a", 1))).toEqual(["a", "b"]);
  });

  it("still lists the boards when the browser blocks storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(order(board("a", 1), board("b", 2))).toEqual(["b", "a"]);
  });
});
