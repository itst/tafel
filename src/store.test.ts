import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardDoc } from "./boardDoc";
import { createBoxItem, type Box, type Item } from "./model";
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

describe("Store drags", () => {
  const texts = (board: BoardDoc): string[] => board.items.map((item) => (item as { text: string }).text);
  const xOf = (items: Item[], id: string): number | undefined => (items.find((item) => item.id === id) as Box | undefined)?.x;
  const at = (id: string, x: number): Map<string, Box> => new Map([[id, { x, y: 0, w: 100, h: 100 }]]);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 16));
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => clearTimeout(handle));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const setup = () => {
    const [mine, theirs] = [note("mine"), note("theirs")];
    const board = BoardDoc.fromItems("Board", [mine, theirs]);
    const peer = new BoardDoc(board.encode());
    const store = new Store("id", board, { x: 0, y: 0, zoom: 1 });
    let writes = 0;
    board.doc.on("update", () => writes++);
    return { mine, theirs, board, peer, store, writes: () => writes };
  };

  it("keeps what others add and edit during a drag", () => {
    const { mine, theirs, board, peer, store } = setup();
    store.dragTo(at(mine.id, 10));
    peer.apply([...peer.items.map((item) => (item.id === theirs.id ? { ...item, text: "edited" } : item)), note("added")] as Item[]);
    board.merge(peer.encode());
    store.dragTo(at(mine.id, 20));
    store.endDrag();
    expect(texts(board)).toEqual(["mine", "edited", "added"]);
    expect(xOf(board.items, mine.id)).toBe(20);
  });

  it("keeps a text edit someone else makes to the dragged item", () => {
    const { mine, board, peer, store } = setup();
    store.dragTo(at(mine.id, 10));
    peer.merge(board.encode());
    peer.apply(peer.items.map((item) => (item.id === mine.id ? { ...item, text: "renamed" } : item)) as Item[]);
    board.merge(peer.encode());
    store.dragTo(at(mine.id, 20));
    store.endDrag();
    expect(texts(board)).toEqual(["renamed", "theirs"]);
    expect(xOf(board.items, mine.id)).toBe(20);
  });

  it("does not bring back a dragged item someone else deleted", () => {
    const { mine, theirs, board, peer, store } = setup();
    store.dragTo(at(mine.id, 10));
    peer.merge(board.encode());
    peer.apply(peer.items.filter((item) => item.id === theirs.id));
    board.merge(peer.encode());
    store.dragTo(at(mine.id, 20));
    store.endDrag();
    expect(texts(board)).toEqual(["theirs"]);
  });

  it("shows every step at once but writes the board at most every 100 ms", () => {
    const { mine, store, writes } = setup();
    for (let x = 1; x <= 60; x++) {
      store.dragTo(at(mine.id, x));
      expect(xOf(store.items, mine.id)).toBe(x);
      vi.advanceTimersByTime(16);
    }
    store.endDrag();
    expect(writes()).toBeLessThanOrEqual(11);
  });

  it("writes the latest position when the pointer rests", () => {
    const { mine, board, store } = setup();
    store.dragTo(at(mine.id, 1));
    store.dragTo(at(mine.id, 2));
    expect(xOf(board.items, mine.id)).toBe(1);
    vi.advanceTimersByTime(100);
    expect(xOf(board.items, mine.id)).toBe(2);
  });

  it("undoes a whole drag as one step", () => {
    const { mine, store } = setup();
    for (const x of [10, 20, 30]) {
      store.dragTo(at(mine.id, x));
      vi.advanceTimersByTime(100);
    }
    store.endDrag();
    expect(xOf(store.items, mine.id)).toBe(30);
    store.undo();
    expect(xOf(store.items, mine.id)).toBe(0);
  });

  it("reverts a cancelled drag and keeps the steps before it", () => {
    const { mine, store } = setup();
    store.commit([...store.items, note("earlier")]);
    store.dragTo(at(mine.id, 10));
    store.dragTo(at(mine.id, 20));
    store.cancelDrag();
    vi.advanceTimersByTime(200);
    expect(xOf(store.items, mine.id)).toBe(0);
    expect(store.items).toHaveLength(3);
  });

  it("keeps unrelated undo history when a remote move supersedes a canceled drag", () => {
    const { mine, store, board, peer } = setup();
    store.commit([...store.items, note("earlier")]);
    store.dragTo(at(mine.id, 10));
    peer.merge(board.encode());
    peer.apply(peer.items.map((item) => item.id === mine.id ? { ...item, x: 30 } : item));
    board.merge(peer.encode());
    store.cancelDrag();
    expect(texts(board)).toContain("earlier");
    expect(xOf(store.items, mine.id)).toBe(30);
    expect(store.canRedo).toBe(false);
    store.undo();
    expect(texts(board)).not.toContain("earlier");
  });

  it("keeps the steps before a canceled drag of an item that someone deleted meanwhile", () => {
    const { mine, store, board, peer } = setup();
    store.commit([...store.items, note("earlier")]);
    store.dragTo(at(mine.id, 10));
    peer.merge(board.encode());
    peer.apply(peer.items.filter((item) => item.id !== mine.id));
    board.merge(peer.encode());
    store.cancelDrag();
    expect(texts(board)).toContain("earlier");
    expect(store.items.some((item) => item.id === mine.id)).toBe(false);
    store.undo();
    expect(texts(board)).not.toContain("earlier");
  });

  it("can still undo the step before a canceled drag", () => {
    const { mine, store, board } = setup();
    store.commit([...store.items, note("earlier")]);
    store.dragTo(at(mine.id, 10));
    store.cancelDrag();
    expect(texts(board)).toContain("earlier");
    store.undo();
    expect(texts(board)).not.toContain("earlier");
  });

  it("keeps the steps before a cancelled drag that moved nothing", () => {
    const { mine, store } = setup();
    store.commit([...store.items, note("earlier")]);
    store.dragTo(at(mine.id, 0));
    store.cancelDrag();
    expect(store.items).toHaveLength(3);
  });
});

describe("Store turns", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
  });
  afterEach(() => vi.unstubAllGlobals());

  const setup = (patch: Partial<Item> = {}) => {
    const item = { ...note("a"), ...patch } as Item;
    const board = BoardDoc.fromItems("Board", [item]);
    const store = new Store("id", board, { x: 0, y: 0, zoom: 1 });
    return { store, board, id: item.id, angle: () => (store.find(item.id) as { angle?: number }).angle };
  };

  it("shows every step at once, but writes only the end, as one undo step", () => {
    const { store, board, id, angle } = setup({ angle: 10 });
    const updates = vi.fn();
    const drawn = vi.fn();
    board.doc.on("update", updates);
    store.subscribe(drawn);
    for (const step of [20, 30, 45]) store.turnTo(id, step);
    expect(angle()).toBe(45);
    expect(drawn).toHaveBeenCalledTimes(3);
    expect(updates).not.toHaveBeenCalled();
    store.endDrag();
    expect(updates).toHaveBeenCalledTimes(1);
    expect(angle()).toBe(45);
    store.undo();
    expect(angle()).toBe(10);
    store.redo();
    expect(angle()).toBe(45);
  });

  it("keeps a text someone else writes into the item meanwhile", () => {
    const { store, board, id, angle } = setup();
    const peer = new BoardDoc(board.encode());
    store.turnTo(id, 30);
    peer.apply(peer.items.map((item) => ({ ...item, text: "theirs" }) as Item));
    board.merge(peer.encode());
    store.endDrag();
    expect(store.find(id)).toMatchObject({ text: "theirs", angle: 30 });
    expect(angle()).toBe(30);
  });

  it("leaves nothing behind when cancelled or turned back to the start", () => {
    for (const end of [(store: Store) => store.cancelDrag(), (store: Store, id: string) => (store.turnTo(id, 0), store.endDrag())]) {
      const { store, board, id, angle } = setup();
      store.turnTo(id, 30);
      end(store, id);
      expect(angle()).toBeUndefined();
      expect(board.undoManager.undoStack).toHaveLength(0);
    }
  });

  it("does nothing to a locked or missing item", () => {
    const { store, board, id, angle } = setup({ locked: true });
    for (const target of [id, "gone"]) {
      store.turnTo(target, 30);
      expect(angle()).toBeUndefined();
      store.endDrag();
    }
    expect(board.undoManager.undoStack).toHaveLength(0);
  });
});

describe("Store concealment", () => {
  const frame = createBoxItem("frame", { x: 0, y: 0, w: 600, h: 400 }, "Step 2");
  const inside = createBoxItem("sticky", { x: 20, y: 20, w: 100, h: 100 }, "in");
  const outside = createBoxItem("sticky", { x: 800, y: 20, w: 100, h: 100 }, "out");
  const setup = (): Store => new Store("id", BoardDoc.fromItems("Board", [frame, inside, outside]), { x: 0, y: 0, zoom: 1 });

  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("conceals a hidden frame's contents from a guided person and covers the frame", () => {
    const store = setup();
    store.setSession(new Set([frame.id]), true);
    expect(store.concealed).toEqual(new Set([inside.id]));
    expect(store.covered).toEqual(new Set([frame.id]));
    expect(store.hiddenFrames).toEqual(new Set([frame.id]));
  });

  it("conceals nothing from a moderator, who still learns which frames are hidden", () => {
    const store = setup();
    store.setSession(new Set([frame.id]), false);
    expect(store.concealed).toEqual(new Set());
    expect(store.covered).toEqual(new Set());
    expect(store.hiddenFrames).toEqual(new Set([frame.id]));
  });

  it("returns the same sets while nothing changed", () => {
    const store = setup();
    store.setSession(new Set([frame.id]), true);
    expect(store.concealed).toBe(store.concealed);
    expect(store.covered).toBe(store.covered);
  });

  it("never selects a concealed item, and says so when a selected one becomes concealed", () => {
    const store = setup();
    let told = 0;
    store.onConcealedSelection(() => told++);
    store.select([inside.id, outside.id]);
    store.setSession(new Set([frame.id]), true);
    expect(store.selection).toEqual(new Set([outside.id]));
    expect(told).toBe(1);
    store.select([inside.id]);
    expect(store.selection).toEqual(new Set());
  });

  it("lets a guided person unlock items unless the layout is locked", () => {
    const store = setup();
    expect(store.canUnlock).toBe(true);
    store.setSession(new Set(), true, true);
    expect(store.canUnlock).toBe(false);
    store.setSession(new Set(), false, true);
    expect(store.canUnlock).toBe(true);
  });

  it("allows a guided person only the tools moderators chose", () => {
    const store = setup();
    expect(store.allowsTool("pen")).toBe(true);
    store.setSession(new Set(), true, false, new Set(["sticky"]));
    expect(store.allowsTool("pen")).toBe(false);
    expect(store.allowsTool("sticky")).toBe(true);
    store.setSession(new Set(), false, false, new Set(["sticky"]));
    expect(store.allowsTool("pen")).toBe(true);
  });

  it("never selects a covered frame, so a guided person cannot move or delete the cover", () => {
    const store = setup();
    store.select([frame.id]);
    store.setSession(new Set([frame.id]), true);
    expect(store.selection).toEqual(new Set());
    store.select([frame.id, outside.id]);
    expect(store.selection).toEqual(new Set([outside.id]));
  });

  it("says whether a new item would be concealed at once", () => {
    const store = setup();
    expect(store.wouldConceal({ x: 20, y: 20, w: 50, h: 50 })).toBe(false);
    store.setSession(new Set([frame.id]), true);
    expect(store.wouldConceal({ x: 20, y: 20, w: 50, h: 50 })).toBe(true);
    expect(store.wouldConceal({ x: 580, y: 20, w: 50, h: 50 })).toBe(false);
  });

  it("forgets the session when another board opens", () => {
    const store = setup();
    store.setSession(new Set([frame.id]), true);
    store.open("other", BoardDoc.fromItems("Other", [frame, inside]), { x: 0, y: 0, zoom: 1 });
    expect(store.concealed).toEqual(new Set());
  });
});
