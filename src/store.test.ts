import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardDoc } from "./boardDoc";
import { createBoxItem, type Item } from "./model";
import { Store } from "./store";

const note = (text: string): Item => createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }, text);

describe("Store notifications", () => {
  let frames: (() => void)[];
  const nextFrame = (): void => {
    const pending = frames;
    frames = [];
    for (const callback of pending) callback();
  };

  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => frames.push(callback));
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
      frames[handle - 1] = () => undefined;
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  const setup = (): { store: Store; board: BoardDoc; calls: () => number } => {
    const board = BoardDoc.fromItems("Board", [note("a")]);
    const store = new Store("id", board, { x: 0, y: 0, zoom: 1 });
    let count = 0;
    store.subscribe(() => count++);
    return { store, board, calls: () => count };
  };

  it("tells listeners about local changes and undo at once", () => {
    const { store, calls } = setup();
    store.commit([...store.items, note("b")]);
    expect(calls()).toBe(1);
    store.undo();
    expect(calls()).toBe(2);
  });

  it("leaves the board and the undo stack alone when a commit changes no item", () => {
    const { store, board, calls } = setup();
    store.commit([...store.items, note("b")]);
    const items = store.items;
    store.commit([...items]);
    expect(store.items).toBe(items);
    expect(calls()).toBe(1);
    store.undo();
    expect(board.items.map((item) => (item as { text: string }).text)).toEqual(["a"]);
  });

  it("tells listeners about remote changes and peers once per frame", () => {
    const { store, board, calls } = setup();
    for (const text of ["x", "y", "z"]) {
      const other = new BoardDoc(board.encode());
      other.apply([...other.items, note(text)]);
      board.merge(other.encode());
    }
    store.setPeers([{ id: 2, name: "Ada", color: "#e53935", moderating: false }]);
    expect(calls()).toBe(0);
    nextFrame();
    expect(calls()).toBe(1);
    expect(store.items).toHaveLength(4);
  });

  it("drops items removed elsewhere from the selection", () => {
    const { store, board } = setup();
    const id = store.items[0].id;
    store.select([id]);
    const other = new BoardDoc(board.encode());
    other.apply([]);
    board.merge(other.encode());
    nextFrame();
    expect(store.selection.size).toBe(0);
  });

  it("does not notify twice when a local change follows a remote one in the same frame", () => {
    const { store, board, calls } = setup();
    const other = new BoardDoc(board.encode());
    other.apply([...other.items, note("remote")]);
    board.merge(other.encode());
    store.commit([...store.items, note("local")]);
    nextFrame();
    expect(calls()).toBe(1);
  });

  it("keeps the items, selection and peers objects while only the view changes, so redraws can be skipped", () => {
    const { store, board } = setup();
    const before = store.items;
    store.select([before[0].id]);
    store.setPeers([{ id: 2, name: "Ada", color: "#e53935", moderating: false }]);
    nextFrame();
    const { selection, peers } = store;
    store.setView({ x: 10, y: 20, zoom: 2 });
    expect(store.items).toBe(before);
    expect(store.selection).toBe(selection);
    expect(store.peers).toBe(peers);

    store.commit([...store.items, note("b")]);
    const committed = store.items;
    expect(committed).not.toBe(before);
    store.undo();
    expect(store.items).not.toBe(committed);

    const undone = store.items;
    const other = new BoardDoc(board.encode());
    other.apply([...other.items, note("remote")]);
    board.merge(other.encode());
    expect(store.items).not.toBe(undone);
  });
});
