/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardDoc } from "./boardDoc";
import { Controller } from "./controller";
import { createBoxItem, createConnector, type BoxItem, type Item } from "./model";
import { Renderer } from "./render";
import { Store } from "./store";

const note = (text: string, x: number): BoxItem => createBoxItem("sticky", { x, y: 100, w: 160, h: 160 }, text);
const texts = (board: BoardDoc): string[] => board.items.map((item) => (item as { text: string }).text);

/** An open board with the notes "mine" and "theirs", and a peer's copy of it. */
function setup() {
  const [mine, theirs] = [note("mine", 100), note("theirs", 500)];
  const board = BoardDoc.fromItems("Board", [mine, theirs]);
  const peer = new BoardDoc(board.encode());
  const store = new Store("id", board, { x: 0, y: 0, zoom: 1 });
  const renderer = new Renderer(document.body);
  const controller = new Controller(store, renderer);
  controller.draw();
  const fromPeer = (change: (items: Item[]) => Item[]): void => {
    peer.merge(board.encode());
    peer.apply(change(peer.items));
    board.merge(peer.encode());
    vi.advanceTimersByTime(20);
  };
  return { mine, theirs, board, store, renderer, controller, fromPeer };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 16));
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => clearTimeout(handle));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("dragging while others edit", () => {
  const pointer = (type: string, target: EventTarget, clientX: number, clientY = 150): void => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "mouse", button: 0, clientX, clientY }));
    vi.advanceTimersByTime(20);
  };
  const othersEdit = (id: string) => (items: Item[]): Item[] =>
    [...items.map((item) => (item.id === id ? { ...item, text: "edited" } : item)), note("added", 900)] as Item[];

  it("moves only the dragged item", () => {
    const { mine, theirs, board, store, renderer, fromPeer } = setup();
    pointer("pointerdown", renderer.svg.querySelector(`[data-id="${mine.id}"] rect`)!, 150);
    pointer("pointermove", window, 180);
    fromPeer(othersEdit(theirs.id));
    pointer("pointermove", window, 200);
    pointer("pointerup", window, 200);
    expect(texts(board)).toEqual(["mine", "edited", "added"]);
    expect(store.find(mine.id)).toMatchObject({ x: 150 });
  });

  it("resizes only the dragged item", () => {
    const { mine, theirs, board, store, renderer, fromPeer } = setup();
    store.select([mine.id]);
    pointer("pointerdown", renderer.svg.querySelector('[data-handle="se"]')!, 260, 260);
    pointer("pointermove", window, 300, 300);
    fromPeer(othersEdit(theirs.id));
    pointer("pointermove", window, 320, 330);
    pointer("pointerup", window, 320, 330);
    expect(texts(board)).toEqual(["mine", "edited", "added"]);
    expect(store.find(mine.id)).toMatchObject({ w: 220, h: 230 });
  });

  it("puts the item back when the gesture is cancelled", () => {
    const { mine, board, renderer } = setup();
    pointer("pointerdown", renderer.svg.querySelector(`[data-id="${mine.id}"] rect`)!, 150);
    pointer("pointermove", window, 200);
    pointer("pointercancel", window, 200);
    expect(board.items[0]).toMatchObject({ x: 100 });
  });
});

describe("typing while others edit", () => {
  const edit = (which: "mine" | "theirs" = "mine") => {
    const board = setup();
    const { store, controller, renderer } = board;
    const { id } = board[which];
    store.select([id]);
    controller.editSelection();
    const label = renderer.labelOf(id)!;
    const type = (text: string): void => {
      label.textContent = text;
    };
    const expectStillEditing = (): void => {
      expect(renderer.labelOf(id)).toBe(label);
      expect(label.isConnected).toBe(true);
      expect(document.activeElement).toBe(label);
    };
    return { ...board, label, type, expectStillEditing };
  };

  it("keeps the edit and shows the new position, size and color", () => {
    const { mine, store, controller, renderer, fromPeer, type, expectStillEditing } = edit();
    type("typed");
    fromPeer((items) => items.map((item) => (item.id === mine.id ? { ...item, x: 300, w: 200, color: "#90caf9" } : item)) as Item[]);
    expectStillEditing();
    const el = renderer.svg.querySelector(`[data-id="${mine.id}"]`)!;
    expect(el.getAttribute("transform")).toBe("translate(300 100)");
    expect(el.querySelector(".sticky-body")!.getAttribute("fill")).toBe("#90caf9");
    expect(el.querySelector("foreignObject")!.getAttribute("width")).toBe("200");
    controller.finishEditing();
    expect(store.find(mine.id)).toMatchObject({ text: "typed", x: 300, color: "#90caf9" });
  });

  it("does not move the edited item in the page when others change the order, since moving it would end the edit", () => {
    const { mine, theirs, renderer, fromPeer, expectStillEditing } = edit("theirs");
    const edited = renderer.svg.querySelector(`[data-id="${theirs.id}"]`)!;
    const inserted = vi.spyOn(edited.parentElement!, "insertBefore");
    fromPeer((items) => [...items].reverse());
    expectStillEditing();
    expect(inserted.mock.calls.map(([el]) => el)).not.toContain(edited);
    expect([...edited.parentElement!.children].map((el) => el.getAttribute("data-id"))).toEqual([theirs.id, mine.id]);
  });

  it("shows and keeps a text others wrote when nothing was typed", () => {
    const { mine, store, controller, renderer, fromPeer } = edit();
    fromPeer((items) => items.map((item) => (item.id === mine.id ? { ...item, text: "theirs now" } : item)) as Item[]);
    controller.finishEditing();
    expect(store.find(mine.id)).toMatchObject({ text: "theirs now" });
    expect(renderer.labelOf(mine.id)!.textContent).toBe("theirs now");
  });

  describe("and someone deletes the item", () => {
    const setupDeletion = () => {
      const board = edit();
      const notices: string[] = [];
      board.controller.onNotice((message) => notices.push(message));
      const remove = (): void => board.fromPeer((items) => items.filter((item) => item.id !== board.mine.id));
      const kept = (): BoxItem | undefined => board.store.items.find((item): item is BoxItem => item.id !== board.mine.id && item.id !== board.theirs.id);
      return { ...board, notices, remove, kept };
    };

    it("keeps the text in a copy and goes on editing there, with the cursor where it was", () => {
      const { mine, store, controller, renderer, type, label, remove, kept, notices } = setupDeletion();
      type("half a sentence");
      window.getSelection()!.collapse(label.firstChild, 4);
      remove();
      const copy = kept()!;
      expect(copy).toEqual({ ...mine, id: copy.id, text: "half a sentence" });
      expect(store.find(mine.id)).toBeUndefined();
      expect([...store.selection]).toEqual([copy.id]);
      const copyLabel = renderer.labelOf(copy.id)!;
      expect(document.activeElement).toBe(copyLabel);
      const cursor = window.getSelection()!;
      expect([cursor.isCollapsed, cursor.anchorNode, cursor.anchorOffset]).toEqual([true, copyLabel.firstChild, 4]);
      copyLabel.textContent = "half a sentence, finished";
      controller.finishEditing();
      expect(store.find(copy.id)).toMatchObject({ text: "half a sentence, finished" });
      expect(notices).toHaveLength(1);
      expect(notices[0]).toContain("kept");
    });

    it("puts the copy where the item was last, not where it was when editing started", () => {
      const { mine, fromPeer, type, remove, kept } = setupDeletion();
      type("typed");
      fromPeer((items) => items.map((item) => (item.id === mine.id ? { ...item, x: 300 } : item)) as Item[]);
      remove();
      expect(kept()).toMatchObject({ x: 300, text: "typed" });
    });

    it("leaves it deleted when nothing was typed, and says so", () => {
      const { store, controller, remove, kept, notices } = setupDeletion();
      remove();
      controller.finishEditing();
      expect(kept()).toBeUndefined();
      expect(store.items).toHaveLength(1);
      expect(notices).toHaveLength(1);
      expect(notices[0]).not.toContain("kept");
    });

    it("keeps the text also when the edit ends before the deletion is shown", () => {
      const { mine, board, controller, type, kept, notices } = setupDeletion();
      type("typed");
      const peer = new BoardDoc(board.encode());
      peer.apply(peer.items.filter((item) => item.id !== mine.id));
      board.merge(peer.encode());
      controller.finishEditing();
      vi.advanceTimersByTime(20);
      expect(kept()).toMatchObject({ text: "typed" });
      expect(document.activeElement).toBe(document.body);
      expect(notices).toHaveLength(1);
    });

    it("never puts the text on another board", () => {
      const { store, controller, type, notices } = setupDeletion();
      type("typed");
      const other = BoardDoc.fromItems("Other", [note("other", 0)]);
      store.open("other", other, { x: 0, y: 0, zoom: 1 });
      controller.finishEditing();
      expect(texts(other)).toEqual(["other"]);
      expect(notices).toEqual([]);
    });
  });
});

describe("labelling a connector", () => {
  const start = (rect: { x: number; y: number; width: number; height: number }) => {
    const { mine, theirs, store, renderer, controller } = setup();
    const connector = createConnector(mine.id, theirs.id);
    store.commit([...store.items, connector]);
    controller.draw();
    const label = renderer.labelOf(connector.id)!;
    // happy-dom has no layout: the canvas is 1000 × 700 and the label is at `rect`
    vi.spyOn(renderer.svg, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 700));
    vi.spyOn(label, "getBoundingClientRect").mockReturnValue(new DOMRect(rect.x, rect.y, rect.width, rect.height));
    store.select([connector.id]);
    controller.editSelection();
    return { store, label };
  };
  const inView = { x: 450, y: 300, width: 100, height: 20 };

  it("shows a hint until something is typed", () => {
    const { label } = start(inView);
    expect(label.hasAttribute("data-empty")).toBe(true);
    label.textContent = "because";
    label.dispatchEvent(new Event("input"));
    expect(label.hasAttribute("data-empty")).toBe(false);
    label.textContent = "";
    label.dispatchEvent(new Event("input"));
    expect(label.hasAttribute("data-empty")).toBe(true);
    label.blur();
    expect(label.hasAttribute("data-empty")).toBe(false);
  });

  it("leaves the view alone when the label is in it", () => {
    expect(start(inView).store.view).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("pans to a label outside the view, clear of the toolbars", () => {
    expect(start({ ...inView, x: 1400, y: -500 }).store.view).toEqual({ x: -580, y: 580, zoom: 1 });
  });
});
