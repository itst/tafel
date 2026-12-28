import { describe, expect, it } from "vitest";
import { MAX_BOARD_ITEMS } from "../../shared/protocol";
import { BoardDoc } from "./boardDoc";
import { createBoxItem, type Item, type StickyItem } from "./model";
import { runsOf } from "./runs";

const note = (text: string): Item => createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }, text);
const texts = (board: BoardDoc): string[] => board.items.map((item) => ("text" in item ? item.text : "")).sort();

describe("BoardDoc.merge", () => {
  it("says how many items are held beyond the limit after two full copies were merged, and shows them once there is room", () => {
    const original = BoardDoc.fromItems("Board", Array.from({ length: MAX_BOARD_ITEMS - 1 }, (_, index) => note(String(index))));
    const here = new BoardDoc(original.encode());
    const there = new BoardDoc(original.encode());
    expect(here.overLimit).toBe(0);
    here.apply([...here.items, note("mine")]);
    there.apply([...there.items, note("theirs"), note("theirs too")]);
    here.merge(there.encode());
    expect(here.items).toHaveLength(MAX_BOARD_ITEMS);
    expect(here.overLimit).toBe(2);
    here.apply(here.items.slice(3));
    expect(here.items).toHaveLength(MAX_BOARD_ITEMS - 1);
    expect(here.overLimit).toBe(0);
  });

  it("combines edits made to two copies of one board", () => {
    const original = BoardDoc.fromItems("Board", [note("shared")]);
    const tab = new BoardDoc(original.encode());
    const other = new BoardDoc(original.encode());
    tab.apply([...tab.items, note("mine")]);
    other.apply([...other.items, note("theirs")]);
    tab.merge(other.encode());
    expect(texts(tab)).toEqual(["mine", "shared", "theirs"]);
  });

  it("does not make merged changes undoable", () => {
    const original = BoardDoc.fromItems("Board", []);
    const tab = new BoardDoc(original.encode());
    const other = new BoardDoc(original.encode());
    tab.apply([note("mine")]);
    other.apply([note("theirs")]);
    tab.merge(other.encode());
    tab.undoManager.undo();
    expect(texts(tab)).toEqual(["theirs"]);
  });

  it("changes nothing and emits no update when the state is already known", () => {
    const board = BoardDoc.fromItems("Board", [note("a")]);
    let updates = 0;
    board.doc.on("update", () => updates++);
    board.merge(board.encode());
    expect(updates).toBe(0);
  });
});

const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(32).fill(7), 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
const PNG = `data:image/png;base64,${btoa(String.fromCharCode(...PNG_BYTES))}`;
const image = (): Item => ({ id: crypto.randomUUID(), kind: "image", x: 0, y: 0, w: 10, h: 10, src: PNG });
const assetCount = (board: BoardDoc): number => board.doc.getMap("assets").size;

describe("BoardDoc stacking", () => {
  it("stacks items missing from the order the same way for everyone", () => {
    const [a, b] = [{ ...note("a"), id: "a" }, { ...note("b"), id: "b" }];
    const boards = [
      [a, b],
      [b, a],
    ].map((items) => {
      const board = new BoardDoc();
      for (const item of items) board.doc.getMap("items").set(item.id, item);
      return board;
    });
    expect(boards[0].items).toEqual(boards[1].items);
  });
});

describe("BoardDoc image assets", () => {
  it("stores one asset for images with the same data", () => {
    const board = BoardDoc.fromItems("Board", [image(), image()]);
    expect(assetCount(board)).toBe(1);
  });

  it("keeps an asset while another image still uses it", () => {
    const [a, b] = [image(), image()];
    const board = BoardDoc.fromItems("Board", [a, b]);
    board.apply([b]);
    expect(assetCount(board)).toBe(1);
    expect(board.items).toEqual([b]);
  });

  it("removes the asset with the last image that uses it, so a reloaded board no longer holds its data", () => {
    const board = BoardDoc.fromItems("Board", [image(), note("text")]);
    const withImage = board.encode().length;
    board.apply(board.items.filter((item) => item.kind !== "image"));
    expect(assetCount(board)).toBe(0);
    expect(new BoardDoc(board.encode()).encode().length).toBeLessThan(withImage - PNG.length / 2);
  });

  it("still removes an image and its asset when a peer stored something that is no item", () => {
    const board = BoardDoc.fromItems("Board", [image(), note("text")]);
    board.doc.getMap("items").set("broken", null);
    board.apply(board.items.filter((item) => item.kind !== "image"));
    expect(assetCount(board)).toBe(0);
  });

  it("brings the image and its data back on undo and removes both again on redo", () => {
    const picture = image();
    const board = BoardDoc.fromItems("Board", [picture]);
    board.undoManager.stopCapturing();
    board.apply([]);
    board.undoManager.undo();
    expect(board.items).toEqual([picture]);
    board.undoManager.redo();
    expect(board.items).toEqual([]);
    expect(assetCount(board)).toBe(0);
  });

  it("keeps the data of an image someone copied while someone else deleted the original", () => {
    const original = BoardDoc.fromItems("Board", [image()]);
    const deleting = new BoardDoc(original.encode());
    const copying = new BoardDoc(original.encode());
    deleting.apply([]);
    copying.apply([...copying.items, { ...copying.items[0], id: crypto.randomUUID() }]);
    const [deleted, copied] = [deleting.encode(), copying.encode()];
    deleting.merge(copied);
    copying.merge(deleted);
    const reloaded = new BoardDoc(copying.encode());
    expect(deleting.items).toEqual([expect.objectContaining({ kind: "image", src: PNG })]);
    expect(reloaded.items).toEqual(deleting.items);
    expect(assetCount(reloaded)).toBe(1);
  });

  /** Two copies of one picture: `board` deleted `mine`, then `peer` the other one, and with it the data. */
  const bothDeleted = (): { mine: Item; board: BoardDoc; peer: BoardDoc } => {
    const [mine, theirs] = [image(), image()];
    const board = BoardDoc.fromItems("Board", [mine, theirs]);
    board.apply(board.items.filter((item) => item.id === theirs.id));
    const peer = new BoardDoc(board.encode());
    peer.apply([]);
    board.merge(peer.encode());
    expect(assetCount(board)).toBe(0);
    return { mine, board, peer };
  };

  it("restores pixels for everyone when undo follows a remote deletion of the last asset reference", () => {
    const { mine, board, peer } = bothDeleted();
    board.undo();
    peer.merge(board.encode());
    expect(board.items).toEqual([mine]);
    expect(peer.items).toEqual([mine]);
    expect(new BoardDoc(board.encode()).items).toEqual([mine]);
  });

  it("removes restored pixels again on redo, and undo and redo go on in turn", () => {
    const { mine, board } = bothDeleted();
    for (let round = 0; round < 2; round++) {
      board.undo();
      expect(new BoardDoc(board.encode()).items).toEqual([mine]);
      expect(board.undoManager.canUndo()).toBe(false);
      board.redo();
      expect(board.items).toEqual([]);
      expect(assetCount(board)).toBe(0);
      expect(board.undoManager.canRedo()).toBe(false);
    }
  });

  it("restores pixels that came from someone else", () => {
    const board = BoardDoc.fromItems("Board", []);
    const peer = new BoardDoc(board.encode());
    const [mine, theirs] = [image(), image()];
    peer.apply([mine, theirs]);
    board.merge(peer.encode());
    board.apply(board.items.filter((item) => item.id === theirs.id));
    peer.merge(board.encode());
    peer.apply([]);
    board.merge(peer.encode());
    board.undo();
    expect(new BoardDoc(board.encode()).items).toEqual([mine]);
  });

  it("reuses data added again after its asset was removed", () => {
    const board = BoardDoc.fromItems("Board", [image()]);
    board.apply([]);
    const again = image();
    board.apply([again]);
    expect(board.items).toEqual([again]);
    expect(assetCount(board)).toBe(1);
  });
});

describe("BoardDoc geometry", () => {
  const PATH = `M0 0 ${"L12.5 37.25 ".repeat(1500)}`;
  const stroke = (): Item => ({ id: crypto.randomUUID(), kind: "ink", x: 0, y: 0, w: 100, h: 100, path: PATH, vw: 100, vh: 100, color: "#212121", width: 3 });
  const geometry = (board: BoardDoc): Map<string, unknown> => new Map(board.doc.getMap("geometry").entries());
  const stored = (board: BoardDoc, id: string): unknown => board.doc.getMap("items").get(id);
  const change = (board: BoardDoc, id: string, patch: object): void => {
    board.undoManager.stopCapturing();
    board.apply(board.items.map((item) => (item.id === id ? ({ ...item, ...patch } as Item) : item)));
  };
  /** A board, and a copy of it in a page of the previous release, which creates no entries in `geometry`. */
  const pair = (item: Item): { board: BoardDoc; previous: BoardDoc } => {
    const state = BoardDoc.fromItems("Board", [item]).encode();
    const [board, previous] = [new BoardDoc(state), new BoardDoc(state, false)];
    board.doc.on("update", (update: Uint8Array) => previous.merge(update));
    previous.doc.on("update", (update: Uint8Array) => board.merge(update));
    return { board, previous };
  };
  const sizeOf = (board: BoardDoc, edit: () => void): number => {
    let size = 0;
    const count = (update: Uint8Array): void => void (size += update.length);
    board.doc.on("update", count);
    edit();
    board.doc.off("update", count);
    return size;
  };

  it("keeps an icon's drawing through saving, and out of its moves", () => {
    const icon: Item = { id: "i", kind: "icon", x: 0, y: 0, w: 200, h: 100, path: "M0 0h20v10z", evenOddPath: "", vx: 5, vy: 6, vw: 20, vh: 10, color: "#000000" };
    const board = new BoardDoc(BoardDoc.fromItems("Board", [icon]).encode());
    expect(board.items).toEqual([icon]);
    change(board, icon.id, { x: 50 });
    expect(stored(board, icon.id)).toEqual(icon);
    expect(board.items).toEqual([{ ...icon, x: 50 }]);
  });

  it("stores a move apart from the item", () => {
    const item = note("a");
    const board = BoardDoc.fromItems("Board", [item]);
    expect(geometry(board).size).toBe(0);
    change(board, item.id, { x: 50 });
    expect(geometry(board).get(item.id)).toEqual({ x: 50, y: 0, w: 100, h: 100 });
    expect(stored(board, item.id)).toEqual(item);
  });

  it("shows items moved by this release where they were moved to", () => {
    const item = note("a");
    const { board, previous } = pair(item);
    change(board, item.id, { x: 50, w: 70 });
    expect(geometry(board).size).toBe(1);
    expect(previous.items).toEqual([{ ...item, x: 50, w: 70 }]);
  });

  it("moves an item that has an entry for everyone", () => {
    const item = note("a");
    const { board, previous } = pair(item);
    change(board, item.id, { x: 50 });
    change(previous, item.id, { x: 80 });
    expect(board.items).toEqual([{ ...item, x: 80 }]);
    expect(previous.items).toEqual(board.items);
  });

  it("sends only the box when a large drawing is moved", () => {
    const item = stroke();
    const { board, previous } = pair(item);
    expect(sizeOf(board, () => change(board, item.id, { x: 50 }))).toBeLessThan(300);
    expect(sizeOf(previous, () => change(previous, item.id, { x: 80 }))).toBeLessThan(300);
  });

  it("keeps both when one person moves an item while another edits its text", () => {
    const item = note("a");
    const start = new BoardDoc(BoardDoc.fromItems("Board", [item]).encode());
    const other = new BoardDoc(start.encode());
    change(start, item.id, { x: 50 });
    change(other, item.id, { text: "edited" });
    start.merge(other.encode());
    other.merge(start.encode());
    expect(start.items).toEqual([{ ...item, x: 50, text: "edited" }]);
    expect(other.items).toEqual(start.items);
  });

  it("undoes and redoes a move also after someone else edited the text", () => {
    const item = note("a");
    const { board, previous } = pair(item);
    change(board, item.id, { x: 50 });
    change(previous, item.id, { text: "edited" });
    board.undoManager.undo();
    expect(board.items).toEqual([{ ...item, text: "edited" }]);
    expect(previous.items).toEqual(board.items);
    board.undoManager.redo();
    expect(previous.items).toEqual([{ ...item, x: 50, text: "edited" }]);
  });

  it("undoes a change of text and size in one step", () => {
    const item = note("a");
    const { board } = pair(item);
    change(board, item.id, { text: "longer", h: 200 });
    expect(board.items).toEqual([{ ...item, text: "longer", h: 200 }]);
    board.undoManager.undo();
    expect(board.items).toEqual([item]);
  });

  it("removes the entry with its item and brings back both on undo", () => {
    const item = note("a");
    const { board, previous } = pair(item);
    change(board, item.id, { x: 50 });
    previous.undoManager.stopCapturing();
    previous.apply([]);
    expect(geometry(board).size).toBe(0);
    previous.undoManager.undo();
    expect(board.items).toEqual([{ ...item, x: 50 }]);
  });

  it("adds an item where it says, even if an entry for its id was left behind", () => {
    const item = note("a");
    const board = new BoardDoc();
    board.doc.getMap("geometry").set(item.id, { x: 1, y: 2, w: 30, h: 40 });
    board.apply([item]);
    expect(board.items).toEqual([item]);
  });

  it("ignores an entry that is no valid box, and anything else in it", () => {
    const item = note("a");
    const board = BoardDoc.fromItems("Board", [item]);
    for (const bad of ["junk", null, { x: 1, y: 2, w: 3 }, { x: Infinity, y: 0, w: 10, h: 10 }]) {
      board.doc.getMap("geometry").set(item.id, bad);
      expect(board.items).toEqual([item]);
    }
    board.doc.getMap("geometry").set(item.id, { x: 1, y: 2, w: 30, h: 40, text: "evil" });
    expect(board.items).toEqual([{ ...item, x: 1, y: 2, w: 30, h: 40 }]);
  });

  it("keeps every item the same object until it changes", () => {
    const [moved, other] = [note("a"), note("b")];
    const board = new BoardDoc(BoardDoc.fromItems("Board", [moved, other]).encode());
    const target = { ...board.items[0], x: 50 } as Item;
    board.apply([target, board.items[1]]);
    const [a, b] = board.items;
    expect(a).toBe(target);
    board.rename("New name");
    expect(board.items[0]).toBe(a);
    expect(board.items[1]).toBe(b);
  });

  it("moves an image without losing its data", () => {
    const item = image();
    const { board, previous } = pair(item);
    change(board, item.id, { x: 50 });
    expect(previous.items).toEqual([{ ...item, x: 50 }]);
    expect(new BoardDoc(board.encode()).items).toEqual(previous.items);
  });

  /** Small seeded random numbers, so a failing run can be repeated. */
  const randomOf = (seed: number) => (limit: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % limit;
  };
  type Edit = { kind: number; index: number; value: number; id: string };
  const randomEdit = (random: (limit: number) => number, id: string): Edit => ({ kind: random(9), index: random(6), value: random(500), id });
  const perform = (board: BoardDoc, { kind, index, value, id }: Edit): void => {
    const target = board.items[index % Math.max(1, board.items.length)];
    board.undoManager.stopCapturing();
    if (kind === 0) board.undoManager.undo();
    else if (kind === 1) board.undoManager.redo();
    else if (kind === 2 || !target) board.apply([...board.items, { ...note("new"), id }]);
    else if (kind === 3) board.apply(board.items.filter((item) => item !== target));
    else if (kind === 4) change(board, target.id, { text: `text ${value}` });
    else if (kind === 5) change(board, target.id, { text: `text ${value}`, h: 50 + value });
    else if (kind === 6) board.apply([...board.items.filter((item) => item !== target), target]);
    else change(board, target.id, { x: value, y: -value });
  };

  it("looks the same with and without entries, whatever one person does", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const random = randomOf(seed);
      const state = BoardDoc.fromItems("Board", [note("a"), note("b"), note("c")]).encode();
      const [board, previous] = [new BoardDoc(state), new BoardDoc(state, false)];
      for (let step = 0; step < 40; step++) {
        const edit = randomEdit(random, `new-${step}`);
        perform(board, edit);
        perform(previous, edit);
        expect(board.items, `seed ${seed}, step ${step}`).toEqual(previous.items);
      }
      expect(new BoardDoc(board.encode()).items).toEqual(board.items);
    }
  });

  it("ends up the same for everyone when this and the previous release edit one board at once", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const random = randomOf(seed);
      const state = BoardDoc.fromItems("Board", [note("a"), note("b"), note("c")]).encode();
      const boards = [new BoardDoc(state), new BoardDoc(state, false), new BoardDoc(state)];
      for (let step = 0; step < 60; step++) {
        perform(boards[random(3)], randomEdit(random, `new-${step}`));
        if (random(4) === 0) boards[random(3)].merge(boards[random(3)].encode());
      }
      for (const board of boards) for (const other of boards) board.merge(other.encode());
      for (const board of boards) expect(board.items, `seed ${seed}`).toEqual(boards[0].items);
    }
  });
});

describe("BoardDoc formatted text", () => {
  const note = { ...createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }, "old"), runs: [{ insert: "old", attributes: { bold: true as const } }] } as StickyItem;

  it("shows a text changed by an older page, which leaves the runs behind, without formats", () => {
    const board = BoardDoc.fromItems("Board", [note]);
    board.apply([{ ...note, text: "new" }]);
    const reopened = new BoardDoc(board.encode());
    expect(reopened.items).toHaveLength(1);
    expect(runsOf(reopened.items[0])).toEqual([{ insert: "new" }]);
  });

  it("moves a formatted note without writing its text again", () => {
    const board = BoardDoc.fromItems("Board", [note]);
    const stored = board.doc.getMap("items").get(note.id);
    board.apply(board.items.map((item) => ({ ...item, x: 50 }) as Item));
    expect(board.doc.getMap("items").get(note.id)).toBe(stored);
    expect(board.items[0]).toMatchObject({ x: 50, runs: note.runs });
  });
});
