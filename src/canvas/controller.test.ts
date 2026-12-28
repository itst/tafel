/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardDoc } from "../board/boardDoc";
import { clipboardContent, itemsFromHtml } from "../board/clipboard";
import { Controller } from "./controller";
import { currentFrame } from "../board/frameIndex";
import * as images from "../board/images";
import { MAX_BOARD_ITEMS } from "../../shared/protocol";
import { createBoxItem, createConnector, textOf, type BoxItem, type ConnectorItem, type FrameItem, type IconItem, type Item } from "../board/model";
import { Renderer } from "./render";
import { Store } from "../board/store";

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

const ICON: IconItem = { id: "i", kind: "icon", x: 0, y: 0, w: 200, h: 100, path: "M0 0h20v10z", evenOddPath: "", vx: 5, vy: 6, vw: 20, vh: 10, color: "#000000" };

describe("icons", () => {
  const withIcon = (patch: Partial<IconItem> = {}) => {
    const board = setup();
    board.store.commit([...board.store.items, { ...ICON, ...patch }]);
    board.store.select([ICON.id]);
    vi.advanceTimersByTime(20);
    return board;
  };

  it("take their color from the stroke swatches, as one undo step", () => {
    const { store, controller } = withIcon();
    controller.setItemOption({ color: "#e53935", target: "fill" });
    expect(store.find(ICON.id)).toMatchObject({ color: "#000000" });
    controller.setItemOption({ color: "#e53935", target: "stroke" });
    expect(store.find(ICON.id)).toMatchObject({ color: "#e53935" });
    store.undo();
    expect(store.find(ICON.id)).toMatchObject({ color: "#000000" });
  });

  it("are drawn path by path in the area they show", () => {
    const { renderer } = withIcon({ path: "M0 0h20v10z\nM1 1h2v2z", evenOddPath: "M3 3h4v4z", color: "#1e88e5" });
    const drawing = renderer.svg.querySelector(`[data-id="${ICON.id}"] svg`)!;
    expect(drawing.getAttribute("viewBox")).toBe("5 6 20 10");
    const drawn = [...drawing.querySelectorAll("path")].map((path) => ["d", "fill", "fill-rule"].map((name) => path.getAttribute(name)));
    expect(drawn).toEqual([
      ["M0 0h20v10z", "#1e88e5", "nonzero"],
      ["M1 1h2v2z", "#1e88e5", "nonzero"],
      ["M3 3h4v4z", "#1e88e5", "evenodd"],
    ]);
  });

  it("keep their proportions when resized by a corner", () => {
    const { store, renderer } = withIcon();
    const drag = (type: string, target: EventTarget, clientX: number, clientY: number): void => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "mouse", button: 0, clientX, clientY }));
      vi.advanceTimersByTime(20);
    };
    drag("pointerdown", renderer.svg.querySelector('[data-handle="se"]')!, 200, 100);
    drag("pointermove", window, 330, 110);
    drag("pointerup", window, 330, 110);
    const { w, h } = store.find(ICON.id) as IconItem;
    expect(w).toBeGreaterThan(200);
    expect(w / h).toBeCloseTo(2);
  });
});

describe("asynchronous board operations", () => {
  it("does not insert an image on a board opened during image processing", async () => {
    const { store, controller } = setup();
    const { id: _id, kind: _kind, x: _x, y: _y, w: _w, h: _h, ...drawing } = ICON;
    const mock = vi.spyOn(images, "importImage").mockResolvedValue(drawing);
    try {
      const job = controller.insertImages([new File(["a"], "a.svg", { type: "image/svg+xml" })]);
      store.open("different", BoardDoc.fromItems("Other", []), store.view);
      await job;
      expect(store.items).toEqual([]);
    } finally { mock.mockRestore(); }
  });

  it("does not paste text into a board opened during a clipboard read", async () => {
    const { store, controller } = setup();
    vi.stubGlobal("navigator", { clipboard: { read: async () => [{ types: ["text/plain"], getType: async () => new Blob(["Private"]) }] } });
    const job = controller.pasteFromClipboard();
    store.open("different", BoardDoc.fromItems("Other", []), store.view);
    await job;
    expect(store.items).toEqual([]);
  });
});

describe("adding image files", () => {
  it("adds icons and pictures together and names the file that could not be read", async () => {
    const { id: _id, kind: _kind, x: _x, y: _y, w: _w, h: _h, ...drawing } = ICON;
    const src = `data:image/png;base64,${btoa("\x89PNG\r\n\x1a\n" + "\0".repeat(24) + "IEND\xaeB`\x82")}`;
    vi.spyOn(images, "importImage").mockImplementation(async (file) => {
      const { name } = file as File;
      if (name === "a.svg") return drawing;
      if (name === "b.png") return { src, width: 10, height: 10 };
      throw new Error("broken");
    });
    const { store, controller } = setup();
    const notices: string[] = [];
    controller.onNotice((message) => notices.push(message));
    const svg = { type: "image/svg+xml" };
    await controller.insertImages([new File(["a"], "a.svg", svg), new File(["b"], "b.png", { type: "image/png" }), new File(["c"], "c.svg", svg)]);
    const added = store.items.filter((item) => store.selection.has(item.id));
    expect(added.map((item) => item.kind)).toEqual(["icon", "image"]);
    expect(notices).toEqual(["c.svg could not be read as an image and was not added."]);
    vi.restoreAllMocks();
  });

  it("reports every dropped file it cannot add, all at once", async () => {
    vi.spyOn(images, "importImage").mockRejectedValue(new Error("broken"));
    const { renderer, controller } = setup();
    const batches: string[][] = [];
    let batch: string[] | undefined;
    controller.onNotice((message) => {
      if (!batch) {
        batches.push((batch = []));
        setTimeout(() => (batch = undefined));
      }
      batch.push(message);
    });
    const files = [new File(["a"], "a.pdf", { type: "application/pdf" }), new File(["b"], "b.heic"), new File(["c"], "c.svg", { type: "image/svg+xml" })];
    renderer.svg.dispatchEvent(Object.assign(new MouseEvent("drop", { cancelable: true }), { dataTransfer: { files } }));
    await vi.advanceTimersByTimeAsync(50);
    expect(batches).toEqual([[expect.stringMatching(/^b\.heic: HEIC/), expect.stringMatching(/^a\.pdf: only/), expect.stringMatching(/^c\.svg could not/)]]);
    vi.restoreAllMocks();
  });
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

describe("Escape during a gesture", () => {
  const pointer = (type: string, target: EventTarget, clientX: number, clientY = 150): void => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "mouse", button: 0, clientX, clientY }));
    vi.advanceTimersByTime(200);
  };
  const escape = (): void => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

  it("puts a moved item back, also for others, and keeps it selected until the next Escape", () => {
    const { mine, board, store, renderer } = setup();
    pointer("pointerdown", renderer.svg.querySelector(`[data-id="${mine.id}"] rect`)!, 150);
    pointer("pointermove", window, 200);
    expect(board.items[0]).toMatchObject({ x: 150 });
    escape();
    expect(board.items[0]).toMatchObject({ x: 100 });
    pointer("pointermove", window, 250);
    pointer("pointerup", window, 250);
    expect(board.items[0]).toMatchObject({ x: 100 });
    expect([...store.selection]).toEqual([mine.id]);
    escape();
    expect(store.selection.size).toBe(0);
  });

  it("gives a resized item its size back", () => {
    const { mine, board, store, renderer } = setup();
    store.select([mine.id]);
    vi.advanceTimersByTime(20);
    pointer("pointerdown", renderer.svg.querySelector('[data-handle="se"]')!, 260, 260);
    pointer("pointermove", window, 320, 330);
    escape();
    pointer("pointerup", window, 320, 330);
    expect(board.items[0]).toMatchObject({ w: 160, h: 160 });
  });

  it("drops a half-drawn line and keeps the pen", () => {
    const { board, controller, renderer } = setup();
    controller.setTool("pen");
    pointer("pointerdown", renderer.svg, 800, 300);
    pointer("pointermove", window, 850, 350);
    escape();
    pointer("pointerup", window, 900, 400);
    expect(board.items).toHaveLength(2);
    expect(controller.tool).toBe("pen");
    escape();
    expect(controller.tool).toBe("select");
  });

  it("gives back the selection a selection frame had replaced", () => {
    const { theirs, store, renderer } = setup();
    store.select([theirs.id]);
    pointer("pointerdown", renderer.svg, 50, 50);
    pointer("pointermove", window, 300, 300);
    escape();
    expect([...store.selection]).toEqual([theirs.id]);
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

  it("keeps the formats typed so far when someone recolors the note", () => {
    const { mine, store, controller, label, fromPeer, expectStillEditing } = edit();
    label.innerHTML = "a <b>word</b>";
    fromPeer((items) => items.map((item) => (item.id === mine.id ? { ...item, color: "#90caf9" } : item)) as Item[]);
    expectStillEditing();
    expect(label.innerHTML).toBe("a <b>word</b>");
    controller.finishEditing();
    expect(store.find(mine.id)).toMatchObject({ text: "a word", color: "#90caf9", runs: [{ insert: "a " }, { insert: "word", attributes: { bold: true } }] });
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

    it("keeps formats and the cursor's place after line breaks in the copy", () => {
      const { renderer, label, remove, kept } = setupDeletion();
      label.innerHTML = "a<br><b>bc</b>";
      window.getSelection()!.collapse(label.querySelector("b")!.firstChild, 1);
      remove();
      const copy = kept()!;
      expect(copy).toMatchObject({ text: "a\nbc", runs: [{ insert: "a\n" }, { insert: "bc", attributes: { bold: true } }] });
      const cursor = window.getSelection()!;
      expect([cursor.anchorNode, cursor.anchorOffset]).toEqual([renderer.labelOf(copy.id)!.querySelector("b")!.firstChild, 1]);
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

describe("placing a connector's label", () => {
  // The connector runs straight from (260, 180) to (500, 180).
  const board = (label?: string) => {
    const { mine, theirs, store, renderer, controller } = setup();
    const connector: ConnectorItem = { ...createConnector(mine.id, theirs.id), ...(label === undefined ? {} : { label }) };
    store.commit([...store.items, connector]);
    controller.draw();
    const { id } = connector;
    const fire = (type: string, target: EventTarget, clientX: number, clientY = 180, extra = {}): void => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "mouse", button: 0, clientX, clientY, ...extra }));
      vi.advanceTimersByTime(20);
    };
    const drag = (toX: number, toY: number, extra = {}): void => {
      fire("pointerdown", renderer.labelOf(id)!, 385);
      fire("pointermove", renderer.svg, toX, toY, extra);
    };
    const drop = (): void => fire("pointerup", renderer.svg, 0);
    const doubleClick = (x: number): void => {
      renderer.svg.querySelector(".connector-hit")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: x, clientY: 183 }));
    };
    const labelX = (): number => Number(renderer.labelOf(id)!.closest("foreignObject")!.getAttribute("x")) + 100;
    const stored = () => store.find(id) as ConnectorItem;
    return { store, renderer, controller, id, connector, fire, drag, drop, doubleClick, labelX, stored };
  };

  it("drags a label along the connector as one undo step", () => {
    const { store, drag, drop, labelX, stored } = board("why");
    drag(445, 230);
    expect(labelX()).toBeCloseTo(440);
    expect(stored().labelAt).toBeUndefined();
    drop();
    expect(stored().labelAt).toBeCloseTo(0.75);
    expect(labelX()).toBeCloseTo(440);
    store.undo();
    expect(stored().labelAt).toBeUndefined();
    expect(labelX()).toBeCloseTo(380);
  });

  it("snaps to the automatic position, which forgets the stored one, unless Alt is held", () => {
    const { drag, drop, stored, fire, renderer, id } = board("why");
    drag(445, 180);
    drop();
    fire("pointerdown", renderer.labelOf(id)!, 440);
    fire("pointermove", renderer.svg, 383);
    drop();
    expect("labelAt" in stored()).toBe(false);
    drag(445, 180, { altKey: true });
    fire("pointermove", renderer.svg, 388, 180, { altKey: true });
    drop();
    expect(stored().labelAt).toBeCloseTo(0.5125);
  });

  it("puts the label back when the drag is cancelled", () => {
    const { fire, renderer, drag, labelX, stored } = board("why");
    drag(445, 180);
    fire("pointercancel", renderer.svg, 445);
    expect(labelX()).toBeCloseTo(380);
    expect(stored().labelAt).toBeUndefined();
  });

  it("does not drag a locked connector's label", () => {
    const { store, connector, controller, drag, drop, stored } = board("why");
    store.commit(store.items.map((item) => (item.id === connector.id ? { ...item, locked: true } : item)) as Item[]);
    controller.draw();
    drag(445, 180);
    drop();
    expect(stored().labelAt).toBeUndefined();
  });

  it("puts a new label where the connector was double-clicked, in one undo step with its text", () => {
    const { store, renderer, controller, id, doubleClick, labelX, stored } = board();
    doubleClick(320);
    expect(labelX()).toBeCloseTo(320);
    renderer.labelOf(id)!.textContent = "here";
    controller.finishEditing();
    expect(stored()).toMatchObject({ label: "here", labelAt: 0.25 });
    expect(labelX()).toBeCloseTo(320);
    store.undo();
    expect(stored().label).toBeUndefined();
    expect(stored().labelAt).toBeUndefined();
  });

  it("leaves an existing label where it is when the connector is double-clicked elsewhere", () => {
    const { controller, doubleClick, labelX, stored } = board("why");
    doubleClick(320);
    expect(labelX()).toBeCloseTo(380);
    controller.finishEditing();
    expect(stored().labelAt).toBeUndefined();
  });
});

describe("participants' tools", () => {
  it("refuses a tool moderators switched off, with a notice, and puts down one that gets switched off", () => {
    const { store, controller } = setup();
    const notices: string[] = [];
    controller.onNotice((message) => notices.push(message));
    controller.setTool("pen");
    store.setSession(new Set(), true, false, new Set(["sticky"]));
    vi.advanceTimersByTime(20);
    expect(controller.tool).toBe("select");
    expect(notices).toEqual([]);
    controller.setTool("pen");
    expect(controller.tool).toBe("select");
    expect(notices).toEqual(["The moderator has switched that tool off for now"]);
    controller.setTool("sticky");
    expect(controller.tool).toBe("sticky");
  });
});

describe("hidden frames", () => {
  it("adds nothing inside a covered frame, and says why", () => {
    const { store, controller, renderer } = setup();
    const frame = createBoxItem("frame", { x: 1000, y: 1000, w: 600, h: 400 }, "Step 2");
    store.commit([...store.items, frame]);
    store.setSession(new Set([frame.id]), true);
    vi.advanceTimersByTime(20);
    const notices: string[] = [];
    controller.onNotice((message) => notices.push(message));
    const body = renderer.svg.querySelector(`[data-id="${frame.id}"] .frame-body`)!;
    body.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 1200, clientY: 1200 }));
    expect(store.items).toHaveLength(3);
    expect(notices).toEqual(["That area is hidden for now"]);
  });

  describe("refuse whatever a participant adds inside them", () => {
    /** A board whose frame at 300,0 to 1300,1000 is covered, with the pointer over it, and a note across its left edge. */
    const covered = (guided = true, beside: Item = { ...note("beside", 280), w: 110, h: 110 }) => {
      const frame = createBoxItem("frame", { x: 300, y: 0, w: 1000, h: 1000 }, "Step 2");
      const board = BoardDoc.fromItems("Board", [frame, beside]);
      const store = new Store("id", board, { x: 0, y: 0, zoom: 1 });
      const renderer = new Renderer(document.body);
      const controller = new Controller(store, renderer);
      store.setSession(new Set([frame.id]), guided);
      const notices: string[] = [];
      controller.onNotice((message) => notices.push(message));
      const pointer = (type: string, target: EventTarget, clientX: number, clientY: number): void => {
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "mouse", button: 0, clientX, clientY }));
        vi.advanceTimersByTime(20);
      };
      const paste = (type: string, value: string): void => {
        const clipboardData = { files: [], getData: (kind: string) => (kind === type ? value : "") };
        document.dispatchEvent(Object.defineProperty(new Event("paste", { bubbles: true, cancelable: true }), "clipboardData", { value: clipboardData }));
      };
      pointer("pointermove", renderer.svg, 700, 500);
      return { store, renderer, controller, notices, beside, pointer, paste };
    };
    const expectRefused = ({ store, notices }: ReturnType<typeof covered>): void => {
      expect(store.items).toHaveLength(2);
      expect(notices).toEqual(["That area is hidden for now"]);
      expect(store.canUndo).toBe(false);
    };

    it("pasted text", () => {
      const board = covered();
      board.paste("text/plain", "my idea");
      expectRefused(board);
    });

    it("pasted items", () => {
      const board = covered();
      board.paste("text/html", clipboardContent([note("copied", 0)]).html);
      expectRefused(board);
    });

    it("images", async () => {
      const board = covered();
      vi.spyOn(images, "importImage").mockResolvedValue({ path: ICON.path, evenOddPath: "", vx: 0, vy: 0, vw: 20, vh: 10, color: "#000000" });
      try {
        await board.controller.insertImages([new File(["a"], "a.svg", { type: "image/svg+xml" })], { x: 700, y: 500 });
      } finally {
        vi.restoreAllMocks();
      }
      expectRefused(board);
    });

    it("duplicates", () => {
      const board = covered();
      board.store.select([board.beside.id]);
      board.controller.duplicateSelection();
      expectRefused(board);
      expect([...board.store.selection]).toEqual([board.beside.id]);
    });

    it("pen strokes", () => {
      const board = covered();
      board.controller.setTool("pen");
      board.pointer("pointerdown", board.renderer.svg, 700, 500);
      board.pointer("pointermove", window, 760, 540);
      board.pointer("pointerup", window, 760, 540);
      expectRefused(board);
    });

    it("the notes a note is split into", () => {
      const board = covered(true, { ...note("one\ntwo\nthree", 250), w: 160 });
      board.store.select([board.beside.id]);
      board.controller.splitSelection();
      expectRefused(board);
      expect(board.store.find(board.beside.id)).toBe(board.beside);
    });

    it("but not what only overlaps them, nor anything a moderator adds", () => {
      const participant = covered();
      participant.pointer("pointermove", participant.renderer.svg, 300, 500);
      participant.paste("text/plain", "at the edge");
      expect(participant.store.items).toHaveLength(3);
      expect(participant.notices).toEqual([]);
      const moderator = covered(false);
      moderator.paste("text/plain", "for step 2");
      expect(moderator.store.items).toHaveLength(3);
      expect(moderator.notices).toEqual([]);
    });
  });
});

describe("formatting whole labels", () => {
  it("formats every label that can be, in one undo step", () => {
    const { mine, theirs, store, controller } = setup();
    const box = { x: 0, y: 400, w: 100, h: 100 };
    const others: Item[] = [
      createBoxItem("frame", box, "Frame"),
      { ...createBoxItem("sticky", box, "locked"), locked: true },
      createBoxItem("sticky", box, ""),
      { ...createConnector(mine.id, theirs.id), label: "arrow" },
    ];
    store.commit([mine, ...others]);
    const before = store.items;
    store.select(before.map((item) => item.id));
    expect(controller.formatState()).toEqual({ bold: false, italic: false, strike: false });
    controller.toggleFormat("bold");
    expect(store.items.filter((item) => "runs" in item).map(textOf)).toEqual(["mine", "arrow"]);
    expect(controller.formatState()?.bold).toBe(true);
    store.undo();
    expect(store.items).toEqual(before);
  });

  it("does nothing without text to format", () => {
    const { store, controller } = setup();
    store.select([]);
    const before = store.items;
    expect(controller.formatState()).toBeUndefined();
    controller.toggleFormat("bold");
    expect(store.items).toBe(before);
  });
});

describe("editing formatted text", () => {
  const edit = (item: Item) => {
    const board = setup();
    board.store.commit([...board.store.items, item]);
    board.store.select([item.id]);
    board.controller.editSelection();
    return { ...board, label: board.renderer.labelOf(item.id)! };
  };
  /** happy-dom has no editing commands; this records them. */
  const recordCommands = (): unknown[][] => {
    const commands: unknown[][] = [];
    Object.assign(document, { execCommand: (...args: unknown[]) => commands.push(args) > 0, queryCommandState: (command: string) => command === "italic" });
    return commands;
  };
  afterEach(() => void Object.assign(document, { execCommand: undefined, queryCommandState: undefined }));

  const transfer = (type: string, data: { text?: string; files?: File[] }): Event =>
    Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
      [type === "paste" ? "clipboardData" : "dataTransfer"]: { files: data.files ?? [], getData: (kind: string) => (kind === "text/plain" ? (data.text ?? "") : "") },
    });

  it("lets browsers format notes, but not a frame's title", () => {
    expect(edit(note("a", 0)).label.getAttribute("contenteditable")).toBe("true");
    document.body.replaceChildren();
    const { label, controller } = edit(createBoxItem("frame", { x: 0, y: 400, w: 100, h: 100 }, "Frame"));
    expect(label.getAttribute("contenteditable")).toBe("plaintext-only");
    expect(controller.formatState()).toBeUndefined();
  });

  it("leaves dropped files to the board and ignores a paste without text", () => {
    const commands = recordCommands();
    const { label, renderer } = edit(note("a", 0));
    const dropped = vi.fn();
    renderer.svg.addEventListener("drop", dropped);
    label.dispatchEvent(transfer("drop", { files: [new File(["x"], "x.png", { type: "image/png" })] }));
    expect(dropped).toHaveBeenCalledOnce();
    label.dispatchEvent(transfer("drop", { text: "dragged" }));
    expect(dropped).toHaveBeenCalledOnce();
    expect(commands).toContainEqual(["insertText", false, "dragged"]);
    commands.length = 0;
    const paste = transfer("paste", {});
    label.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    expect(commands).toEqual([]);
    expect(label.textContent).toBe("a");
  });

  it("formats the text being edited, not the whole selection, with the keys and the buttons", () => {
    const commands = recordCommands();
    const { label, store, controller } = edit(note("a", 0));
    const before = store.items;
    commands.length = 0;
    expect(controller.formatState()).toEqual({ bold: false, italic: true, strike: false });
    controller.toggleFormat("bold");
    label.dispatchEvent(new KeyboardEvent("keydown", { key: "X", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    const underline = new KeyboardEvent("keydown", { key: "u", metaKey: true, bubbles: true, cancelable: true });
    label.dispatchEvent(underline);
    expect(commands.map(([name]) => name)).toEqual(["bold", "strikeThrough"]);
    expect(underline.defaultPrevented).toBe(true);
    expect(store.items).toBe(before);
  });
});

describe("touching the text being edited", () => {
  const touch = (type: string, target: EventTarget, pointerId: number): void => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, pointerType: "touch", button: 0, clientX: 520, clientY: 150 }));
  };

  it("does not count as a finger on the board, since iPadOS never says when it is lifted", () => {
    const { mine, theirs, store, renderer, controller } = setup();
    store.select([mine.id]);
    controller.editSelection();
    const label = renderer.labelOf(mine.id)!;
    touch("pointerdown", label, 1);
    touch("pointerdown", label, 2);
    expect(controller.isEditingText()).toBe(true);
    touch("pointerdown", renderer.labelOf(theirs.id)!, 3);
    touch("pointerup", window, 3);
    expect(controller.isEditingText()).toBe(false);
    expect([...store.selection]).toEqual([theirs.id]);
  });
});

describe("turning an item with its handle", () => {
  const MIDDLE = { x: 180, y: 180 };
  const at = (degrees: number): { clientX: number; clientY: number } => {
    const radians = ((degrees - 90) * Math.PI) / 180;
    return { clientX: MIDDLE.x + 108 * Math.cos(radians), clientY: MIDDLE.y + 108 * Math.sin(radians) };
  };
  const turn = (pointerType = "mouse") => {
    const board = setup();
    const { mine, store, renderer } = board;
    store.select([mine.id]);
    vi.advanceTimersByTime(20);
    const send = (type: string, target: EventTarget, degrees: number, keys: PointerEventInit = {}, pointerId = 7): void => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, pointerType, button: 0, ...at(degrees), ...keys }));
      vi.advanceTimersByTime(20);
    };
    send("pointerdown", renderer.svg.querySelector('[data-handle="rotate"]')!, 0);
    const to = (degrees: number, keys?: PointerEventInit): number | undefined => {
      send("pointermove", window, degrees, keys);
      return (store.find(mine.id) as BoxItem).angle;
    };
    return { ...board, send, to, angle: () => (store.find(mine.id) as BoxItem).angle };
  };

  it("follows the pointer, as one undo step", () => {
    const { to, send, angle, store } = turn();
    expect([to(30), to(70), to(90)]).toEqual([30, 70, 90]);
    send("pointerup", window, 90);
    expect(angle()).toBe(90);
    store.undo();
    expect(angle()).toBeUndefined();
  });

  it("snaps near 45° steps with the mouse, more easily with a finger", () => {
    const mouse = turn();
    expect([mouse.to(43), mouse.to(41)]).toEqual([45, 41]);
    document.body.replaceChildren();
    const finger = turn("touch");
    expect([finger.to(41), finger.to(38)]).toEqual([45, 38]);
  });

  it("goes freely with Alt and in 15° steps with Shift, also when pressed on the way", () => {
    const { to } = turn();
    expect([to(44), to(44, { altKey: true }), to(50, { shiftKey: true }), to(50)]).toEqual([45, 44, 45, 50]);
  });

  it("is undone by a second finger, which zooms instead", () => {
    const { to, send, angle, renderer, store } = turn("touch");
    expect(to(60)).toBe(60);
    send("pointerdown", renderer.svg, 200, {}, 8);
    expect(angle()).toBeUndefined();
    send("pointermove", window, 90);
    expect(angle()).toBeUndefined();
    expect(store.view).not.toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("is undone by Escape, and stays so while the pointer moves on", () => {
    const { mine, to, angle, store } = turn();
    to(60);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    to(90);
    expect(angle()).toBeUndefined();
    expect([...store.selection]).toEqual([mine.id]);
  });

  it("does nothing on a mere click", () => {
    const { send, angle, store } = turn();
    send("pointerup", window, 0);
    expect(angle()).toBeUndefined();
    expect(store.selection.size).toBe(1);
  });
});

describe("setting an angle", () => {
  it("turns the given item as one undo step, also when another one is selected by then", () => {
    const { mine, theirs, store, controller } = setup();
    store.select([theirs.id]);
    controller.setAngle(mine.id, 47);
    expect([mine, theirs].map(({ id }) => (store.find(id) as BoxItem).angle)).toEqual([47, undefined]);
    store.undo();
    expect((store.find(mine.id) as BoxItem).angle).toBeUndefined();
  });

  it("leaves locked items, frames, missing items and equal angles alone", () => {
    const { mine, theirs, board, store, controller } = setup();
    const frame = createBoxItem("frame", { x: 0, y: 0, w: 50, h: 50 });
    store.commit([...store.items.map((item) => (item.id === theirs.id ? ({ ...item, locked: true } as Item) : item)), frame]);
    const { items } = store;
    for (const [id, angle] of [[mine.id, 0], [theirs.id, 45], [frame.id, 45], ["gone", 45]] as const) controller.setAngle(id, angle);
    expect(store.items).toBe(items);
    expect(board.undoManager.undoStack).toHaveLength(1);
  });
});

describe("resizing a turned item", () => {
  it("follows its own sides", () => {
    const { mine, store, renderer } = setup();
    store.commit(store.items.map((item) => (item.id === mine.id ? ({ ...item, angle: 90 } as Item) : item)));
    store.select([mine.id]);
    vi.advanceTimersByTime(20);
    const send = (type: string, target: EventTarget, clientY: number): void => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "mouse", button: 0, clientX: 180, clientY }));
      vi.advanceTimersByTime(20);
    };
    send("pointerdown", renderer.svg.querySelector('[data-handle="e"]')!, 260);
    send("pointermove", window, 300);
    send("pointerup", window, 300);
    expect(store.find(mine.id)).toMatchObject({ x: 80, y: 120, w: 200, h: 160, angle: 90 });
  });
});

describe("double-tapping a selected item on one of its handles", () => {
  const doubleTap = (renderer: Renderer): void => {
    for (const pointerId of [1, 2]) {
      const handle = renderer.svg.querySelector('[data-handle="s"]')!;
      for (const [type, target] of [["pointerdown", handle], ["pointerup", window]] as const)
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, pointerType: "touch", button: 0, clientX: 180, clientY: 260 }));
      vi.advanceTimersByTime(20);
    }
  };

  it("edits the item, since a small item is mostly covered by its handles", () => {
    const { mine, store, renderer, controller } = setup();
    store.select([mine.id]);
    vi.advanceTimersByTime(20);
    doubleTap(renderer);
    expect(store.items).toHaveLength(2);
    expect(controller.isEditingText()).toBe(true);
    expect([...store.selection]).toEqual([mine.id]);
  });

  it("keeps the text focused when Safari then simulates a mouse press beside it", () => {
    const { mine, store, renderer } = setup();
    store.select([mine.id]);
    vi.advanceTimersByTime(20);
    doubleTap(renderer);
    const press = (target: Element): boolean => target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    expect(press(renderer.svg.querySelector('[data-handle="s"]')!)).toBe(false);
    expect(press(renderer.labelOf(mine.id)!)).toBe(true);
  });

  it("does nothing when several items are selected", () => {
    const { mine, theirs, store, renderer, controller } = setup();
    store.select([mine.id, theirs.id]);
    vi.advanceTimersByTime(20);
    doubleTap(renderer);
    expect(store.items).toHaveLength(2);
    expect(controller.isEditingText()).toBe(false);
  });
});

describe("fingers whose end iPadOS never reports", () => {
  const touch = (type: string, target: EventTarget, pointerId: number, pointerType = "touch"): void => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, pointerType, button: 0, clientX: 520, clientY: 150 }));
  };
  const reportFingers = (type: string, down: number): void => {
    window.dispatchEvent(Object.assign(new Event(type), { touches: Array.from({ length: down }) }));
  };

  it("are forgotten once fewer fingers are down, so a pinch cannot block the board", () => {
    const { theirs, store, renderer } = setup();
    touch("pointerdown", renderer.svg, 1);
    touch("pointerdown", renderer.svg, 2);
    reportFingers("touchend", 1);
    touch("pointerdown", renderer.labelOf(theirs.id)!, 3);
    reportFingers("touchstart", 1);
    touch("pointerup", window, 3);
    expect([...store.selection]).toEqual([theirs.id]);
  });

  it("do not interrupt a Pencil stroke", () => {
    const { store, renderer, controller } = setup();
    controller.setTool("pen");
    touch("pointerdown", renderer.svg, 1, "pen");
    touch("pointerdown", renderer.svg, 2);
    reportFingers("touchend", 0);
    touch("pointerup", window, 1, "pen");
    expect(store.items.some((item) => item.kind === "ink")).toBe(true);
  });
});

describe("zooming with the wheel or a trackpad pinch outside the board", () => {
  const scroll = (target: Element, keys: { ctrlKey?: boolean; metaKey?: boolean } = {}): boolean => {
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 10 });
    for (const [key, value] of Object.entries(keys)) Object.defineProperty(event, key, { value });
    return target.dispatchEvent(event);
  };

  it("does not zoom the page, while plain scrolling still works", () => {
    const { store } = setup();
    const toolbar = document.body.appendChild(document.createElement("div"));
    toolbar.addEventListener("wheel", (e) => e.stopPropagation());
    const { view } = store;
    expect(scroll(toolbar, { ctrlKey: true })).toBe(false);
    expect(scroll(toolbar, { metaKey: true })).toBe(false);
    expect(scroll(toolbar)).toBe(true);
    expect(store.view).toEqual(view);
  });
});

describe("going to a frame", () => {
  const frame = (id: string, box: { x: number; y: number; w: number; h: number }): FrameItem => ({ ...(createBoxItem("frame", box) as FrameItem), id });
  const cluster = frame("cluster", { x: 960, y: 270, w: 1880, h: 980 });
  const top3 = frame("top3", { x: 960, y: 1320, w: 1880, h: 260 });

  /** A short frame below a large one, as in the Brainstorm template, in a window with a size (happy-dom has no layout). */
  const atTop3 = () => {
    const board = setup();
    Object.defineProperty(board.renderer.svg, "clientWidth", { value: 1440 });
    Object.defineProperty(board.renderer.svg, "clientHeight", { value: 850 });
    board.store.commit([cluster, top3]);
    board.controller.viewport.goToFrame(top3);
    return board;
  };

  it("is at the frame it went to, even when a larger one covers more of the view", () => {
    const { store, controller } = atTop3();
    expect(currentFrame(store.items, controller.viewport.visibleWorldBox())).toBe(cluster.id);
    expect(controller.viewport.frameInView()).toBe(top3.id);
  });

  it("goes by what is in view once the view changes", () => {
    const { store, controller } = atTop3();
    store.setView({ ...store.view, y: store.view.y + 1 });
    expect(controller.viewport.frameInView()).toBe(cluster.id);
  });

  it("forgets a frame that was deleted", () => {
    const { store, controller } = atTop3();
    store.commit(store.items.filter((item) => item.id !== top3.id));
    expect(controller.viewport.frameInView()).toBe(cluster.id);
  });
});

describe("copying for other apps", () => {
  type Copied = { html: string; text: string };
  const fire = (type: "copy" | "cut"): Copied => {
    const data = new Map<string, string>();
    const clipboardData = { setData: (format: string, value: string) => void data.set(format, value) };
    window.document.dispatchEvent(Object.defineProperty(new Event(type, { bubbles: true, cancelable: true }), "clipboardData", { value: clipboardData }));
    return { html: data.get("text/html") ?? "", text: data.get("text/plain") ?? "" };
  };
  const carried = ({ html }: Copied): string[] => (JSON.parse(itemsFromHtml(html)!) as Item[]).map(({ id }) => id).sort();

  const frame = createBoxItem("frame", { x: 1000, y: 0, w: 600, h: 600 }, "Step 1");
  const locked = { ...note("locked", 1010), locked: true as const };
  const loose = note("loose", 1300);
  const across = note("across the edge", 1550);

  const withFrame = () => {
    const board = setup();
    board.store.commit([frame, ...board.store.items, locked, loose, across]);
    return board;
  };

  it("gives one note as its plain text, and several as a list", () => {
    const { store, mine, theirs } = setup();
    store.select([mine.id]);
    expect(fire("copy").text).toBe("mine");
    store.select([mine.id, theirs.id]);
    expect(fire("copy").text).toBe("- mine\n\n- theirs");
  });

  it("adds the votes the notes got", () => {
    const { store, controller, mine, theirs } = setup();
    controller.voteResults = () => [{ round: "r", endedAt: 1, totals: { [mine.id]: 2 } }];
    store.select([mine.id, theirs.id]);
    expect(fire("copy").text).toBe("- mine (2 votes)\n\n- theirs");
  });

  it("takes a frame with all that lies in it, locked or not", () => {
    const { store } = withFrame();
    store.select([frame.id]);
    const copied = fire("copy");
    expect(carried(copied)).toEqual([frame.id, locked.id, loose.id].sort());
    expect(copied.text).toBe("## Step 1\n\n- locked\n\n- loose");
  });

  it("leaves out what is hidden from this person", () => {
    const { store } = withFrame();
    const inner = createBoxItem("frame", { x: 1280, y: 60, w: 300, h: 300 }, "Secret");
    store.commit([inner, ...store.items]);
    store.setSession(new Set([inner.id]), true);
    store.select([frame.id]);
    const copied = fire("copy");
    expect(carried(copied)).not.toContain(loose.id);
    expect(carried(copied)).not.toContain(inner.id);
    expect(copied.html + copied.text).not.toMatch(/loose|Secret/);
  });

  it("cuts only the frame itself, as before", () => {
    const { store } = withFrame();
    store.select([frame.id]);
    expect(carried(fire("cut"))).toEqual([frame.id]);
    expect(store.items.map(({ id }) => id)).toContain(loose.id);
  });
});

describe("splitting a note into its lines", () => {
  it("selects the new notes, and one Undo brings the original back", () => {
    const { store, controller } = setup();
    const list = { ...note("- a\n- b\n- c", 900) };
    store.commit([...store.items, list]);
    store.select([list.id]);
    controller.splitSelection();
    expect(store.items.map(textOf)).toEqual(["mine", "theirs", "a", "b", "c"]);
    expect(store.selection.size).toBe(3);
    store.undo();
    expect(store.items.map(textOf)).toEqual(["mine", "theirs", "- a\n- b\n- c"]);
  });

  it("leaves a locked note alone", () => {
    const { store, controller } = setup();
    store.commit([...store.items, { ...note("a\nb\nc", 900), locked: true }]);
    store.select([store.items[2].id]);
    controller.splitSelection();
    expect(store.items).toHaveLength(3);
  });

  it("keeps the original and says so when the board would get too full", () => {
    const { store, controller } = setup();
    const list = note("a\nb\nc", 900);
    store.commit([...Array.from({ length: MAX_BOARD_ITEMS - 2 }, (_, i) => note("", i)), list]);
    store.select([list.id]);
    const said = vi.fn();
    controller.onNotice(said);
    controller.splitSelection();
    expect(store.items.at(-1)).toBe(list);
    expect(said).toHaveBeenCalledWith(expect.stringContaining("too full"));
  });
});

describe("copyStickies", () => {
  const withFrames = (filler = 0) => {
    const board = setup();
    const from = createBoxItem("frame", { x: 0, y: 0, w: 800, h: 400 }, "From");
    const to = createBoxItem("frame", { x: 1000, y: 0, w: 800, h: 400 }, "To");
    board.store.commit([from, to, ...board.store.items, ...Array.from({ length: filler }, (_, i) => note("", 5000 + i))]);
    const ids = new Set([board.mine.id, board.theirs.id]);
    return { ...board, from, to, ids };
  };
  const locked = (store: Store): string[] => store.items.filter((item) => item.locked).map((item) => item.id);

  it("copies, locks the originals, selects the copies and goes to the frame", () => {
    const { store, renderer, controller, from, to, ids } = withFrames();
    Object.defineProperty(renderer.svg, "clientWidth", { value: 1440 });
    Object.defineProperty(renderer.svg, "clientHeight", { value: 900 });
    expect(controller.copyStickies(ids, to.id, from.id)).toEqual({ copied: 2, outside: 0 });
    expect(locked(store)).toEqual([...ids]);
    const copies = store.items.slice(-2);
    expect(copies.map(textOf)).toEqual(["mine", "theirs"]);
    expect(store.selection).toEqual(new Set(copies.map((item) => item.id)));
    expect(controller.viewport.frameInView()).toBe(to.id);
  });

  it("is one undo step", () => {
    const { store, controller, from, to, ids } = withFrames();
    const before = store.items;
    controller.copyStickies(ids, to.id, from.id);
    store.undo();
    expect(store.items).toEqual(before);
    expect(locked(store)).toEqual([]);
  });

  it("leaves a full board as it is and says so", () => {
    const { store, controller, from, to, ids } = withFrames(MAX_BOARD_ITEMS - 4);
    const before = store.items;
    const said = vi.fn();
    controller.onNotice(said);
    expect(controller.copyStickies(ids, to.id, from.id)).toBeUndefined();
    expect(store.items).toBe(before);
    expect(said).toHaveBeenCalledWith(expect.stringContaining("This board is full"));
  });

  it("does nothing when the frame is gone", () => {
    const { store, controller, ids } = withFrames();
    const before = store.items;
    expect(controller.copyStickies(ids, "gone")).toBeUndefined();
    expect(store.items).toBe(before);
  });
});

describe("selecting with the keyboard", () => {
  const pressKey = (key: string, shiftKey = false): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", { key, shiftKey, cancelable: true, bubbles: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };

  it("goes from item to item and lets Tab leave the board at the end", () => {
    const { mine, theirs, store, controller } = setup();
    const said: string[] = [];
    controller.onSpoken((text) => said.push(text));
    store.select([mine.id]);
    expect(pressKey("Tab").defaultPrevented).toBe(true);
    expect([...store.selection]).toEqual([theirs.id]);
    expect(said).toEqual(["Sticky note, Yellow, theirs, 2 of 2"]);
    expect(pressKey("Tab").defaultPrevented).toBe(false);
    expect([...store.selection]).toEqual([theirs.id]);
    expect(pressKey("Tab", true).defaultPrevented).toBe(true);
    expect([...store.selection]).toEqual([mine.id]);
  });

  it("leaves Tab to the browser while nothing is selected", () => {
    const { store, renderer } = setup();
    renderer.svg.setAttribute("tabindex", "0");
    renderer.svg.focus();
    expect(document.activeElement).toBe(renderer.svg);
    expect(pressKey("Tab").defaultPrevented).toBe(false);
    expect(store.selection.size).toBe(0);
  });

  it("neither selects nor reads out what a hidden frame conceals", () => {
    const { mine, theirs, store, controller } = setup();
    const said: string[] = [];
    controller.onSpoken((text) => said.push(text));
    const cover = createBoxItem("frame", { x: 450, y: 50, w: 300, h: 300 }, "Secret");
    const after = note("after", 900);
    store.commit([cover, ...store.items, after]);
    store.setSession(new Set([cover.id]), true);
    store.select([mine.id]);
    pressKey("Tab");
    expect([...store.selection]).toEqual([after.id]);
    expect(said.join()).not.toMatch(/theirs|Secret/);
    expect(store.concealed.has(theirs.id)).toBe(true);
  });
});
