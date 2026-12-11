/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardDoc } from "./boardDoc";
import { Controller } from "./controller";
import { createBoxItem, type BoxItem, type Item } from "./model";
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
});
