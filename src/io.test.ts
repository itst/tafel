/** @vitest-environment happy-dom */
import { describe, expect, it, vi } from "vitest";
import { BoardDoc } from "./boardDoc";
import type { BoardRecord } from "./db";
import { boardsFile, boardsIn } from "./io";
import { createBoxItem, type Item } from "./model";

const note = (text: string): Item => createBoxItem("sticky", { x: 0, y: 0, w: 160, h: 160 }, text);

function record(name: string, items: Item[]): BoardRecord {
  const board = BoardDoc.fromItems(name, items);
  return { id: crypto.randomUUID(), name, view: { x: 0, y: 0, zoom: 1 }, updatedAt: 0, state: board.encode() };
}

const fileOf = (content: BlobPart[]): File => new File(content, "boards.tafel.json");
const readAll = async (file: File) => Promise.all((await boardsIn(file)).map((read) => read()));

describe("a file with all boards", () => {
  it("brings back every board with its name and items", async () => {
    const [first, second] = [[note("a"), note("b")], [note("c")]];
    const { content, failed } = boardsFile([record("First", first), record("Second", second)]);
    expect(failed).toBe(0);
    expect(await readAll(fileOf([content]))).toEqual([
      { name: "First", items: first, skipped: 0 },
      { name: "Second", items: second, skipped: 0 },
    ]);
  });

  it("leaves out a board that cannot be read and counts it, instead of losing the others", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { ...record("Broken", []), state: new Uint8Array([255, 255, 255]) };
    const { content, failed } = boardsFile([broken, record("Good", [note("a")])]);
    expect(failed).toBe(1);
    expect((await readAll(fileOf([content]))).map((board) => board.name)).toEqual(["Good"]);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it("reads each board on its own, so a damaged one does not stop the rest", async () => {
    const good = { format: "tafel", version: 1, name: "Good", items: [] };
    const boards = await boardsIn(fileOf([JSON.stringify({ format: "tafel-boards", version: 1, boards: [{ format: "other" }, good] })]));
    await expect(boards[0]()).rejects.toThrow("is not a Tafel board file");
    expect(await boards[1]()).toMatchObject({ name: "Good" });
  });
});

describe("a file with one board", () => {
  it("is read as that board", async () => {
    const items = [note("a")];
    expect(await readAll(fileOf([JSON.stringify({ format: "tafel", version: 1, name: "One", items })]))).toEqual([{ name: "One", items, skipped: 0 }]);
  });

  it("keeps the first of several items with the same id and counts the others as not imported", async () => {
    const first = note("a");
    const items = [first, { ...note("b"), id: first.id }, note("c")];
    const [board] = await readAll(fileOf([JSON.stringify({ format: "tafel", version: 1, name: "One", items })]));
    expect(board.items).toEqual([items[0], items[2]]);
    expect(board.skipped).toBe(1);
  });
});
