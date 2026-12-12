import { describe, expect, it } from "vitest";
import { BoardDoc } from "./boardDoc";
import { createBoxItem, type Item } from "./model";

const note = (text: string): Item => createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }, text);
const texts = (board: BoardDoc): string[] => board.items.map((item) => ("text" in item ? item.text : "")).sort();

describe("BoardDoc.merge", () => {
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

  it("reuses data added again after its asset was removed", () => {
    const board = BoardDoc.fromItems("Board", [image()]);
    board.apply([]);
    const again = image();
    board.apply([again]);
    expect(board.items).toEqual([again]);
    expect(assetCount(board)).toBe(1);
  });
});
